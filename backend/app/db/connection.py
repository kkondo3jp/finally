"""Connection management and lazy database initialization."""

from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

import aiosqlite

from .schema import create_schema, seed_defaults

logger = logging.getLogger(__name__)

DB_PATH_ENV_VAR = "FINALLY_DB_PATH"

# backend/app/db/connection.py -> repo root is four levels up
_REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_DB_PATH = _REPO_ROOT / "db" / "finally.db"

_path_override: Path | None = None
_initialized: set[Path] = set()
_init_lock = asyncio.Lock()


def get_db_path() -> Path:
    """Resolve the database file path: explicit override, then env var, then default."""
    if _path_override is not None:
        return _path_override
    env_value = os.environ.get(DB_PATH_ENV_VAR, "").strip()
    if env_value:
        return Path(env_value).expanduser().resolve()
    return DEFAULT_DB_PATH


def set_db_path(path: str | Path | None) -> None:
    """Override the database path programmatically. Pass None to fall back to env/default.

    Intended for tests; production should set FINALLY_DB_PATH.
    """
    global _path_override
    _path_override = Path(path).expanduser().resolve() if path is not None else None


def reset_initialization_state() -> None:
    """Forget which database files have been initialized. For test isolation."""
    _initialized.clear()


async def initialize(path: Path | None = None) -> None:
    """Create the schema and seed defaults if this database hasn't been set up yet.

    Idempotent and safe to call concurrently; only the first call per path does work.
    """
    db_path = path or get_db_path()
    if db_path in _initialized:
        return

    async with _init_lock:
        if db_path in _initialized:
            return
        db_path.parent.mkdir(parents=True, exist_ok=True)
        async with aiosqlite.connect(db_path, timeout=10.0) as conn:
            conn.row_factory = aiosqlite.Row
            await conn.execute("PRAGMA journal_mode=WAL")
            await create_schema(conn)
            await seed_defaults(conn)
        _initialized.add(db_path)
        logger.info("Database ready at %s", db_path)


@asynccontextmanager
async def connect() -> AsyncIterator[aiosqlite.Connection]:
    """Open a connection to the database, initializing it on first use."""
    db_path = get_db_path()
    await initialize(db_path)
    async with aiosqlite.connect(db_path, timeout=10.0) as conn:
        conn.row_factory = aiosqlite.Row
        yield conn
