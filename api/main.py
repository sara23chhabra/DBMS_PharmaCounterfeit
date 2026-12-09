# FastAPI application entrypoint for PharmaCounterfeit
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.config import CORS_ORIGINS, DB_NAME
from api.db import get_mongo_db, system_cursor
from api.errors import register_exception_handlers
from api.routers import auth, graph, integrity, ledger, operations, verify

app = FastAPI(
    title="PharmaCounterfeit API",
    description="Backend REST API for the interactive pharmaceutical supply-chain and hash-linked ledger demo.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)
app.include_router(auth.router)
app.include_router(graph.router)
app.include_router(operations.router)
app.include_router(ledger.router)
app.include_router(integrity.router)
app.include_router(verify.router)


@app.get("/health", tags=["System"])
def health_check() -> dict:
    mysql_ok = False
    mongo_ok = False
    errors: dict[str, str] = {}

    try:
        with system_cursor(dictionary=True) as (_conn, cur):
            cur.execute("SELECT 1 AS ok")
            mysql_ok = cur.fetchone()["ok"] == 1
    except Exception as exc:
        errors["mysql"] = str(exc)

    try:
        mongo_db = get_mongo_db()
        mongo_db.command("ping")
        mongo_ok = True
    except Exception as exc:
        errors["mongodb"] = str(exc)

    payload: dict = {
        "status": "ok" if (mysql_ok and mongo_ok) else "degraded",
        "database": DB_NAME,
        "mysql": mysql_ok,
        "mongodb": mongo_ok,
    }
    if errors:
        payload["errors"] = errors
    return payload