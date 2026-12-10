# Server-side authentication, MySQL credential verification, and role enforcement
import re
import secrets
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

import mysql.connector
from fastapi import Depends, Header

from api.config import ACCOUNT_BY_USER, TOKEN_TTL_SECONDS
from api.db import get_user_mysql, system_cursor
from api.errors import APIError

ROLE_TO_WORKSPACE_TYPE: dict[str, str] = {
    "role_admin": "admin",
    "role_app": "app",
    "role_manufacturer": "manufacturer",
    "role_distributor": "distributor",
    "role_retailer": "retailer",
    "role_detection": "detection",
    "role_ledger": "ledger",
    "role_readonly": "readonly",
}

WORKSPACE_TO_ROLE: dict[str, str] = {v: k for k, v in ROLE_TO_WORKSPACE_TYPE.items()}

ROLE_CAPABILITIES: dict[str, list[str]] = {
    "role_admin": [
        "tamper_mysql",
        "tamper_mongo",
        "revert_tamper",
        "reconcile",
        "seal_ledger",
        "approve_batch",
        "recall_batch",
    ],
    "role_app": [
        "approve_batch",
        "recall_batch",
        "dispatch_shipment",
        "receive_shipment",
        "create_batch",
        "generate_packs",
        "sell_pack",
    ],
    "role_manufacturer": [
        "view_material_lots",
        "view_batches",
        "create_batch",
        "generate_packs",
        "dispatch_shipment",
    ],
    "role_distributor": [
        "view_incoming_shipments",
        "receive_shipment",
        "view_stock",
        "dispatch_shipment",
    ],
    "role_retailer": [
        "view_incoming_shipments",
        "receive_shipment",
        "view_stock",
        "sell_pack",
    ],
    "role_detection": ["view_anomalies"],
    "role_ledger": ["seal_ledger"],
    "role_readonly": ["read_views"],
}


@dataclass
class SessionRecord:
    token: str
    username: str
    password: str
    role: str
    workspace_type: str
    participant_id: int | None
    participant_name: str | None
    participant_type: str | None
    capabilities: list[str]
    created_at: float
    expires_at: float
    extra: dict[str, Any] = field(default_factory=dict)

    def to_public_dict(self) -> dict[str, Any]:
        return {
            "username": self.username,
            "role": self.role,
            "workspace_type": self.workspace_type,
            "participant_id": self.participant_id,
            "participant_name": self.participant_name,
            "participant_type": self.participant_type,
            "capabilities": self.capabilities,
            "expires_at": datetime.fromtimestamp(self.expires_at, tz=timezone.utc).isoformat(),
        }


_sessions: dict[str, SessionRecord] = {}
_sessions_lock = threading.Lock()


def normalize_expected_role(raw_role: str | None) -> str | None:
    if not raw_role:
        return None
    cleaned = raw_role.strip().lower()
    if cleaned in ROLE_TO_WORKSPACE_TYPE:
        return cleaned
    if cleaned in WORKSPACE_TO_ROLE:
        return WORKSPACE_TO_ROLE[cleaned]
    return cleaned


def _parse_mysql_roles(raw_current_role: str | None) -> list[str]:
    if not raw_current_role or raw_current_role.upper() == "NONE":
        return []
    # Matches patterns like `role_distributor`@`%`
    matches = re.findall(r"`([^`]+)`@`[^`]+`", raw_current_role)
    if matches:
        return matches
    return [part.split("@")[0].strip("`'\" ") for part in raw_current_role.split(",") if part.strip()]


def _extract_participant_id(username: str) -> int | None:
    m = re.match(r"^p_(\d+)$", username)
    return int(m.group(1)) if m else None


def authenticate_user(
    username: str,
    password: str,
    expected_role: str | None = None,
    expected_participant_id: int | None = None,
) -> SessionRecord:
    uname = username.strip()
    if not uname or not password:
        raise APIError(400, "MISSING_CREDENTIALS", "Username and password are required.")

    # Validate credentials by opening a real MySQL connection as this user
    try:
        conn = get_user_mysql(uname, password)
    except mysql.connector.Error as err:
        raise APIError(
            401,
            "INVALID_CREDENTIALS",
            "Invalid database username or password.",
            {"errno": getattr(err, "errno", None)},
        )

    try:
        cur = conn.cursor(dictionary=True)
        cur.execute("SELECT USER() AS mysql_user, CURRENT_ROLE() AS current_role")
        row = cur.fetchone() or {}
        cur.close()
    finally:
        conn.close()

    active_roles = _parse_mysql_roles(row.get("current_role"))
    known_role = None
    for r in active_roles:
        if r in ROLE_TO_WORKSPACE_TYPE:
            known_role = r
            break

    if not known_role:
        acct = ACCOUNT_BY_USER.get(uname)
        if acct:
            known_role = acct["role"]
        else:
            raise APIError(
                403,
                "NO_ASSIGNED_ROLE",
                "This MySQL account does not have an active PharmaCounterfeit role.",
            )

    participant_id = _extract_participant_id(uname)

    # Enforce role-specific login screen constraints if requested by the frontend
    normalized_expected = normalize_expected_role(expected_role)
    if normalized_expected and known_role != normalized_expected:
        raise APIError(
            403,
            "ROLE_MISMATCH",
            f"This login page requires {normalized_expected}, but '{uname}' has role {known_role}.",
            {"expected_role": normalized_expected, "actual_role": known_role},
        )

    if expected_participant_id is not None and participant_id != expected_participant_id:
        raise APIError(
            403,
            "PARTICIPANT_MISMATCH",
            f"This workspace belongs to participant {expected_participant_id}, not '{uname}'.",
            {"expected_participant_id": expected_participant_id, "actual_participant_id": participant_id},
        )

    participant_name = None
    participant_type = None
    if participant_id is not None:
        with system_cursor(dictionary=True) as (_sconn, scur):
            scur.execute(
                "SELECT name, participant_type FROM participant WHERE participant_id = %s",
                (participant_id,),
            )
            prow = scur.fetchone()
            if prow:
                participant_name = prow["name"]
                participant_type = prow["participant_type"]

    now = time.time()
    token = secrets.token_urlsafe(32)
    session = SessionRecord(
        token=token,
        username=uname,
        password=password,
        role=known_role,
        workspace_type=ROLE_TO_WORKSPACE_TYPE.get(known_role, "unknown"),
        participant_id=participant_id,
        participant_name=participant_name,
        participant_type=participant_type,
        capabilities=ROLE_CAPABILITIES.get(known_role, []),
        created_at=now,
        expires_at=now + TOKEN_TTL_SECONDS,
    )

    with _sessions_lock:
        _prune_expired_locked(now)
        _sessions[token] = session

    return session


def _prune_expired_locked(now: float) -> None:
    expired = [tok for tok, rec in _sessions.items() if rec.expires_at <= now]
    for tok in expired:
        _sessions.pop(tok, None)


def revoke_token(token: str) -> bool:
    with _sessions_lock:
        return _sessions.pop(token, None) is not None


def _extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise APIError(401, "AUTH_REQUIRED", "Missing Authorization header.")
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise APIError(401, "INVALID_AUTH_HEADER", "Use 'Authorization: Bearer <token>'.")
    return parts[1].strip()


def get_current_session(authorization: str | None = Header(default=None)) -> SessionRecord:
    token = _extract_bearer_token(authorization)
    now = time.time()
    with _sessions_lock:
        _prune_expired_locked(now)
        rec = _sessions.get(token)
    if not rec:
        raise APIError(401, "INVALID_OR_EXPIRED_TOKEN", "Session token is invalid or expired. Please log in again.")
    return rec


def require_roles(*allowed_roles: str) -> Callable[[SessionRecord], SessionRecord]:
    allowed_set = set(allowed_roles)

    def _dependency(session: SessionRecord = Depends(get_current_session)) -> SessionRecord:
        if session.role not in allowed_set:
            raise APIError(
                403,
                "FORBIDDEN_ROLE",
                f"Role '{session.role}' is not permitted to perform this action.",
                {"required_roles": sorted(allowed_set), "actual_role": session.role},
            )
        return session

    return _dependency