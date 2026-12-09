# Environment and account configuration for the FastAPI backend
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_env_file(path: Path = ROOT / ".env") -> bool:
    # Load KEY=VALUE pairs from .env without overriding existing environment variables
    if not path.exists():
        return False
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        os.environ.setdefault(key, value)
    return True


ENV_FOUND = load_env_file()

os.environ.setdefault("DB_NAME", "pharma_counterfeit_db")
DB_NAME: str = os.environ["DB_NAME"]
MYSQL_HOST: str = os.environ.get("MYSQL_HOST", "localhost")
MYSQL_PORT: int = int(os.environ.get("MYSQL_PORT", "3306"))
MONGO_URI: str = os.environ.get("MONGO_URI", "mongodb://localhost:27017")

ADMIN_USER: str = os.environ.get("MYSQL_ADMIN_USER", "admin")
ADMIN_PASSWORD: str = os.environ.get("MYSQL_ADMIN_PASSWORD", "")

# Export system credentials so common.config.get_mysql() works for ledger and verify jobs
os.environ["MYSQL_USER"] = ADMIN_USER
os.environ["MYSQL_PASSWORD"] = ADMIN_PASSWORD

# CORS origins for local React dev servers (Vite / CRA)
_raw_origins = os.environ.get(
    "CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000",
)
CORS_ORIGINS: list[str] = [o.strip() for o in _raw_origins.split(",") if o.strip()]

TOKEN_TTL_SECONDS: int = int(os.environ.get("API_TOKEN_TTL_SECONDS", "28800"))
TAMPER_BACKUP_PATH: Path = ROOT / "api" / "tamper_backup.json"
DEMO_MODE: bool = os.environ.get("DEMO_MODE", "false").strip().lower() in ("1", "true", "yes")

# Known project accounts and workspace mappings (never stores raw passwords)
ACCOUNTS: list[dict] = [
    {
        "user": ADMIN_USER,
        "role": "role_admin",
        "participant_id": None,
        "label": "System Administrator",
        "env": "MYSQL_ADMIN_PASSWORD",
    },
    {
        "user": "app",
        "role": "role_app",
        "participant_id": None,
        "label": "Operations Desk",
        "env": "MYSQL_APP_PASSWORD",
    },
    {
        "user": "p_5",
        "role": "role_manufacturer",
        "participant_id": 5,
        "label": "Manufacturer M1 (Vardhan Life Sciences)",
        "env": "MYSQL_P5_PASSWORD",
    },
    {
        "user": "p_11",
        "role": "role_distributor",
        "participant_id": 11,
        "label": "Distributor D4 (Sagar Medical Agencies)",
        "env": "MYSQL_P11_PASSWORD",
    },
    {
        "user": "p_23",
        "role": "role_retailer",
        "participant_id": 23,
        "label": "Retailer R1 (Care Plus Chemists)",
        "env": "MYSQL_P23_PASSWORD",
    },
    {
        "user": "detection",
        "role": "role_detection",
        "participant_id": None,
        "label": "Detection Analyst",
        "env": "MYSQL_DETECTION_PASSWORD",
    },
    {
        "user": "ledger",
        "role": "role_ledger",
        "participant_id": None,
        "label": "Ledger Service",
        "env": "MYSQL_LEDGER_PASSWORD",
    },
    {
        "user": "readonly",
        "role": "role_readonly",
        "participant_id": None,
        "label": "Read-Only Viewer",
        "env": "MYSQL_READONLY_PASSWORD",
    },
]

ACCOUNT_BY_USER: dict[str, dict] = {a["user"]: a for a in ACCOUNTS}
WORKSPACE_BY_PARTICIPANT_ID: dict[int, dict] = {
    a["participant_id"]: a for a in ACCOUNTS if a["participant_id"] is not None
}