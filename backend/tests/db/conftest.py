"""Fixtures giving every db test its own isolated SQLite file."""

import pytest

from app import db


@pytest.fixture(autouse=True)
def temp_db(tmp_path, monkeypatch):
    """Point the persistence layer at a fresh file under tmp_path for the duration of a test."""
    monkeypatch.delenv(db.DB_PATH_ENV_VAR, raising=False)
    path = tmp_path / "finally.db"
    db.reset_initialization_state()
    db.set_db_path(path)
    yield path
    db.set_db_path(None)
    db.reset_initialization_state()
