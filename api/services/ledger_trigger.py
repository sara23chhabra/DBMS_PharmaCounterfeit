# Thread-safe, coalesced background trigger for ledger/ledger_writer.py
import logging
import threading
from datetime import datetime, timezone
from typing import Any

from fastapi import BackgroundTasks

logger = logging.getLogger("api.ledger_trigger")

_state_lock = threading.Lock()
_run_lock = threading.Lock()
_worker_active = False
_rerun_requested = False

_last_seal_state: dict[str, Any] = {
    "in_progress": False,
    "last_run_at": None,
    "last_error": None,
}


def _execute_single_pass() -> dict[str, Any]:
    with _run_lock:
        with _state_lock:
            _last_seal_state["in_progress"] = True
        try:
            from ledger import ledger_writer

            ledger_writer.run()
            now_iso = datetime.now(timezone.utc).isoformat()
            with _state_lock:
                _last_seal_state["last_run_at"] = now_iso
                _last_seal_state["last_error"] = None
            return {"sealed": True, "ran_at": now_iso, "error": None}
        except Exception as exc:
            logger.exception("Ledger seal failed: %s", exc)
            now_iso = datetime.now(timezone.utc).isoformat()
            with _state_lock:
                _last_seal_state["last_run_at"] = now_iso
                _last_seal_state["last_error"] = str(exc)
            return {"sealed": False, "ran_at": now_iso, "error": str(exc)}
        finally:
            with _state_lock:
                _last_seal_state["in_progress"] = False


def _background_seal_worker() -> None:
    global _worker_active, _rerun_requested
    while True:
        with _state_lock:
            _rerun_requested = False
        _execute_single_pass()
        with _state_lock:
            if not _rerun_requested:
                _worker_active = False
                return


def run_ledger_seal_sync() -> dict[str, Any]:
    # Synchronous manual seal endpoint (POST /api/ledger/seal)
    return _execute_single_pass()


def schedule_ledger_seal(background_tasks: BackgroundTasks) -> None:
    # Coalesce rapid operation events into at most one running + one queued pass
    global _worker_active, _rerun_requested
    with _state_lock:
        if _worker_active:
            _rerun_requested = True
            return
        _worker_active = True
    background_tasks.add_task(_background_seal_worker)


def get_seal_runtime_state() -> dict[str, Any]:
    with _state_lock:
        return dict(_last_seal_state)