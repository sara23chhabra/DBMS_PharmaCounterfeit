# Database connection helpers for system reads and per-user authenticated operations
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Generator

import mysql.connector
from mysql.connector.connection import MySQLConnection
from pymongo import MongoClient
from pymongo.database import Database

from api.config import ADMIN_PASSWORD, ADMIN_USER, DB_NAME, MYSQL_HOST, MYSQL_PORT, MONGO_URI


def get_system_mysql() -> MySQLConnection:
    # Open a MySQL connection as the configured system account
    return mysql.connector.connect(
        host=MYSQL_HOST,
        port=MYSQL_PORT,
        user=ADMIN_USER,
        password=ADMIN_PASSWORD,
        database=DB_NAME,
        autocommit=False,
    )


def get_user_mysql(username: str, password: str) -> MySQLConnection:
    # Open a MySQL connection authenticated as a specific database user
    return mysql.connector.connect(
        host=MYSQL_HOST,
        port=MYSQL_PORT,
        user=username,
        password=password,
        database=DB_NAME,
        autocommit=False,
    )


_mongo_client: MongoClient | None = None


def get_mongo_db() -> Database:
    # Return the active MongoDB database instance
    global _mongo_client
    if _mongo_client is None:
        _mongo_client = MongoClient(MONGO_URI)
    return _mongo_client[DB_NAME]


def serialize_value(val: Any) -> Any:
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, (datetime, date)):
        return val.isoformat()
    return val


def serialize_row(row: dict[str, Any]) -> dict[str, Any]:
    return {k: serialize_value(v) for k, v in row.items()}


def serialize_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [serialize_row(r) for r in rows]


@contextmanager
def system_cursor(dictionary: bool = True) -> Generator[tuple[MySQLConnection, Any], None, None]:
    conn = get_system_mysql()
    cur = conn.cursor(dictionary=dictionary)
    try:
        yield conn, cur
    finally:
        cur.close()
        conn.close()


@contextmanager
def user_cursor(
    username: str, password: str, dictionary: bool = True
) -> Generator[tuple[MySQLConnection, Any], None, None]:
    conn = get_user_mysql(username, password)
    cur = conn.cursor(dictionary=dictionary)
    try:
        yield conn, cur
    finally:
        cur.close()
        conn.close()