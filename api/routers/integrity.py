# Integrity verification, tamper simulation, and revert endpoints
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from api.auth import SessionRecord, require_roles
from api.services.integrity import (
    get_integrity_status,
    revert_tampering,
    run_structured_reconciliation,
    tamper_mongo_block,
    tamper_mysql,
)

router = APIRouter(prefix="/api/integrity", tags=["Ledger Integrity & Tamper Demo"])


class TamperBlockRequest(BaseModel):
    block_index: int = Field(0, ge=0, description="Target ledger block_index to tamper (default 0)")


class RevertTamperRequest(BaseModel):
    target: Literal["all", "mysql", "block"] = "all"
    block_index: int | None = Field(None, ge=0, description="Optional block_index check when reverting a block")


@router.get("/status")
def integrity_status(
    refresh: bool = Query(
        False,
        description="Set true to force a fresh full reconciliation against MySQL and MongoDB.",
    ),
) -> dict[str, Any]:
    return get_integrity_status(refresh=refresh)


@router.post("/reconcile")
def trigger_reconciliation(
    _session: SessionRecord = Depends(require_roles("role_admin", "role_app", "role_detection")),
) -> dict[str, Any]:
    return run_structured_reconciliation()


@router.post("/tamper/mysql")
def simulate_mysql_tamper(
    session: SessionRecord = Depends(require_roles("role_admin")),
) -> dict[str, Any]:
    return tamper_mysql(session)


@router.post("/tamper/block")
def simulate_mongo_block_tamper(
    payload: TamperBlockRequest | None = None,
    _session: SessionRecord = Depends(require_roles("role_admin")),
) -> dict[str, Any]:
    idx = payload.block_index if payload is not None else 0
    return tamper_mongo_block(block_index=idx)


@router.post("/revert")
def simulate_revert_tampering(
    payload: RevertTamperRequest | None = None,
    session: SessionRecord = Depends(require_roles("role_admin")),
) -> dict[str, Any]:
    target = payload.target if payload is not None else "all"
    bidx = payload.block_index if payload is not None else None
    return revert_tampering(session, target=target, block_index=bidx)