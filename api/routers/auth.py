# Authentication endpoints and role login targets for the React frontend
from typing import Any

import mysql.connector
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from api.auth import (
    ROLE_CAPABILITIES,
    ROLE_TO_WORKSPACE_TYPE,
    SessionRecord,
    authenticate_user,
    get_current_session,
    revoke_token,
)
from api.config import ACCOUNTS
from api.db import serialize_rows, system_cursor

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class LoginRequest(BaseModel):
    username: str
    password: str
    expected_role: str | None = None
    expected_participant_id: int | None = None


@router.post("/login")
def login(payload: LoginRequest) -> dict[str, Any]:
    session = authenticate_user(
        username=payload.username,
        password=payload.password,
        expected_role=payload.expected_role,
        expected_participant_id=payload.expected_participant_id,
    )
    return {
        "token": session.token,
        "token_type": "bearer",
        "user": session.to_public_dict(),
    }


@router.get("/me")
def get_me(session: SessionRecord = Depends(get_current_session)) -> dict[str, Any]:
    return {"user": session.to_public_dict()}


@router.post("/logout")
def logout(session: SessionRecord = Depends(get_current_session)) -> dict[str, Any]:
    revoke_token(session.token)
    return {"logged_out": True, "username": session.username}


@router.get("/login-targets")
def get_login_targets() -> dict[str, Any]:
    # Public metadata describing which system roles (admin, app) and participant nodes have login screens
    live_users: set[str] | None = None
    participant_map: dict[int, dict[str, Any]] = {}

    with system_cursor(dictionary=True) as (_conn, cur):
        try:
            cur.execute("SELECT User FROM mysql.user WHERE Host = 'localhost'")
            live_users = {row["User"] for row in cur.fetchall()}
        except mysql.connector.Error:
            live_users = None

        pids = [a["participant_id"] for a in ACCOUNTS if a["participant_id"] is not None]
        if pids:
            placeholders = ",".join(["%s"] * len(pids))
            cur.execute(
                f"""
                SELECT participant_id, name, participant_type, city, state, license_status
                FROM participant
                WHERE participant_id IN ({placeholders})
                """,
                pids,
            )
            for prow in serialize_rows(cur.fetchall()):
                participant_map[int(prow["participant_id"])] = prow

    system_roles: list[dict[str, Any]] = []
    participant_workspaces: list[dict[str, Any]] = []

    for acct in ACCOUNTS:
        uname = acct["user"]
        role = acct["role"]
        if live_users is not None and uname not in live_users:
            continue

        if acct["participant_id"] is None:
            if role in ("role_admin", "role_app"):
                system_roles.append(
                    {
                        "login_username": uname,
                        "expected_role": role,
                        "workspace_type": ROLE_TO_WORKSPACE_TYPE.get(role, "unknown"),
                        "label": acct["label"],
                        "capabilities": ROLE_CAPABILITIES.get(role, []),
                    }
                )
        else:
            pid = int(acct["participant_id"])
            pinfo = participant_map.get(pid, {})
            participant_workspaces.append(
                {
                    "participant_id": pid,
                    "name": pinfo.get("name", acct["label"]),
                    "participant_type": pinfo.get("participant_type"),
                    "city": pinfo.get("city"),
                    "state": pinfo.get("state"),
                    "license_status": pinfo.get("license_status"),
                    "login_username": uname,
                    "expected_role": role,
                    "workspace_type": ROLE_TO_WORKSPACE_TYPE.get(role, "unknown"),
                    "capabilities": ROLE_CAPABILITIES.get(role, []),
                }
            )

    return {
        "system_roles": system_roles,
        "participant_workspaces": participant_workspaces,
    }