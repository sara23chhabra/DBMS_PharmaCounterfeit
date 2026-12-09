# Structured error types and FastAPI exception handlers
import re
from typing import Any

import mysql.connector
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


RULE_STATUS_MAP: dict[str, tuple[int, str]] = {
    "WRONG_PARTICIPANT_TYPE": (400, "A participant of the wrong type was used."),
    "INVALID_LINK": (400, "Trading links may only follow Supplier -> Manufacturer -> Distributor -> Retailer -> Consumer."),
    "APPEND_ONLY": (403, "Supply-chain history (trace_event) is append-only and cannot be modified or deleted."),
    "LICENSE_NOT_ACTIVE": (403, "The sender's license is not ACTIVE."),
    "NOT_YOUR_ACCOUNT": (403, "This login belongs to a different participant and cannot act for the requested ID."),
    "WRONG_SENDER_TYPE": (403, "A distributor can only receive shipments sent by a MANUFACTURER."),
    "NO_LOTS": (400, "A batch must use at least one raw-material lot."),
    "LOT_NOT_AT_FACTORY": (400, "One of the selected material lots was delivered to a different manufacturer."),
    "BATCH_NOT_PENDING": (409, "Only a PENDING batch can be approved."),
    "BATCH_NOT_FOUND": (404, "No batch exists with this ID."),
    "BATCH_NOT_APPROVED": (409, "Packs can only be generated after QC has APPROVED the batch."),
    "PACKS_ALREADY_GENERATED": (409, "Packs have already been generated for this batch."),
    "NO_LINK": (400, "No trading link exists between these two participants."),
    "USE_SELL_PACK": (400, "Sales to a consumer must use the sell-pack operation, not dispatch."),
    "NO_SERIALS": (400, "At least one serial number is required."),
    "NOT_OWNER": (403, "The sender does not currently own every pack in the list."),
    "NOT_IN_STOCK": (409, "Every pack must be IN_STOCK for this operation."),
    "SHIPMENT_NOT_FOUND": (404, "No shipment exists with this ID."),
    "NOT_IN_TRANSIT": (409, "This shipment is not in DISPATCHED status and has already been processed."),
    "PACK_NOT_FOUND": (404, "This serial number is not a registered pack."),
    "RECALLED": (409, "This pack belongs to a recalled batch and cannot be sold."),
    "EXPIRED": (409, "This pack is past its expiry date and cannot be sold."),
    "ALREADY_RECALLED": (409, "This batch has already been recalled."),
}

PRIVILEGE_ERRNOS = {1044, 1045, 1142, 1143, 1227, 1356, 1370}


class APIError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}


def error_payload(code: str, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "error": {
            "code": code,
            "message": message,
            "details": details or {},
        }
    }


def map_mysql_error(err: mysql.connector.Error) -> APIError:
    msg = str(getattr(err, "msg", None) or err)
    errno = getattr(err, "errno", None)
    sqlstate = getattr(err, "sqlstate", None)

    # Trigger and stored-procedure SIGNAL SQLSTATE '45000'
    if errno == 1644 or sqlstate == "45000":
        code, _, sentence = msg.partition(":")
        code = code.strip()
        if code in RULE_STATUS_MAP:
            status_code, plain = RULE_STATUS_MAP[code]
            return APIError(
                status_code=status_code,
                code=code,
                message=plain,
                details={"errno": errno, "sqlstate": sqlstate, "db_message": msg},
            )
        return APIError(
            status_code=400,
            code=code or "BUSINESS_RULE_ERROR",
            message=sentence.strip() or msg,
            details={"errno": errno, "sqlstate": sqlstate, "db_message": msg},
        )

    # MySQL role and object privilege refusals
    if errno in PRIVILEGE_ERRNOS or "Access denied" in msg or "command denied" in msg:
        return APIError(
            status_code=403,
            code="DB_PERMISSION_DENIED",
            message="Database permission denied for this account.",
            details={"errno": errno, "db_message": msg},
        )

    # CHECK constraint
    if errno == 3819:
        m = re.search(r"constraint '([^']+)'", msg)
        cname = m.group(1) if m else "CHECK_CONSTRAINT"
        return APIError(
            status_code=400,
            code="CHECK_CONSTRAINT_VIOLATED",
            message=f"Table constraint '{cname}' was violated.",
            details={"errno": errno, "constraint": cname, "db_message": msg},
        )

    # Duplicate key
    if errno == 1062:
        return APIError(
            status_code=409,
            code="DUPLICATE_ENTRY",
            message="A record with this unique value already exists.",
            details={"errno": errno, "db_message": msg},
        )

    # Foreign key
    if errno in (1451, 1452, 1216, 1217):
        return APIError(
            status_code=400,
            code="FOREIGN_KEY_ERROR",
            message="Referenced record does not exist or is still in use.",
            details={"errno": errno, "db_message": msg},
        )

    return APIError(
        status_code=400,
        code="DATABASE_ERROR",
        message=msg,
        details={"errno": errno, "sqlstate": sqlstate},
    )


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(APIError)
    async def handle_api_error(_request: Request, exc: APIError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_payload(exc.code, exc.message, exc.details),
        )

    @app.exception_handler(mysql.connector.Error)
    async def handle_mysql_error(_request: Request, exc: mysql.connector.Error) -> JSONResponse:
        mapped = map_mysql_error(exc)
        return JSONResponse(
            status_code=mapped.status_code,
            content=error_payload(mapped.code, mapped.message, mapped.details),
        )

    @app.exception_handler(HTTPException)
    async def handle_http_error(_request: Request, exc: HTTPException) -> JSONResponse:
        code = "HTTP_ERROR"
        if exc.status_code == 401:
            code = "UNAUTHORIZED"
        elif exc.status_code == 403:
            code = "FORBIDDEN"
        elif exc.status_code == 404:
            code = "NOT_FOUND"
        return JSONResponse(
            status_code=exc.status_code,
            content=error_payload(code, str(exc.detail)),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content=error_payload(
                "VALIDATION_ERROR",
                "Invalid request payload or query parameters.",
                {"errors": exc.errors()},
            ),
        )