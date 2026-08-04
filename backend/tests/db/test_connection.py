"""Tests for path resolution and lazy initialization."""

import sqlite3

import pytest

from app import db

TABLES = {
    "users_profile",
    "watchlist",
    "positions",
    "trades",
    "portfolio_snapshots",
    "chat_messages",
}


def table_names(path):
    with sqlite3.connect(path) as conn:
        rows = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    return {row[0] for row in rows}


class TestPathResolution:
    def test_override_wins_over_env(self, tmp_path, monkeypatch):
        monkeypatch.setenv(db.DB_PATH_ENV_VAR, str(tmp_path / "from_env.db"))
        db.set_db_path(tmp_path / "explicit.db")
        assert db.get_db_path() == tmp_path / "explicit.db"

    def test_env_var_used_when_no_override(self, tmp_path, monkeypatch):
        db.set_db_path(None)
        monkeypatch.setenv(db.DB_PATH_ENV_VAR, str(tmp_path / "from_env.db"))
        assert db.get_db_path() == (tmp_path / "from_env.db").resolve()

    def test_default_path_when_unset(self, monkeypatch):
        db.set_db_path(None)
        monkeypatch.delenv(db.DB_PATH_ENV_VAR, raising=False)
        assert db.get_db_path() == db.DEFAULT_DB_PATH
        assert db.get_db_path().name == "finally.db"


class TestLazyInitialization:
    async def test_file_is_not_created_until_first_use(self, temp_db):
        assert not temp_db.exists()
        await db.initialize()
        assert temp_db.exists()

    async def test_creates_all_tables(self, temp_db):
        await db.initialize()
        assert TABLES <= table_names(temp_db)

    async def test_creates_missing_parent_directory(self, tmp_path):
        nested = tmp_path / "deep" / "nested" / "finally.db"
        db.set_db_path(nested)
        await db.initialize()
        assert nested.exists()

    async def test_seeds_profile_and_watchlist(self, temp_db):
        assert await db.get_cash_balance() == db.DEFAULT_CASH_BALANCE
        assert await db.list_watchlist() == db.DEFAULT_WATCHLIST

    async def test_seeding_is_idempotent(self, temp_db):
        await db.initialize()
        db.reset_initialization_state()
        await db.initialize()
        assert await db.list_watchlist() == db.DEFAULT_WATCHLIST

    async def test_reseeding_does_not_clobber_existing_data(self, temp_db):
        await db.set_cash_balance(4242.0)
        await db.remove_watchlist_ticker("AAPL")

        db.reset_initialization_state()
        await db.initialize()

        assert await db.get_cash_balance() == 4242.0
        assert "AAPL" not in await db.list_watchlist()

    async def test_any_repository_call_triggers_initialization(self, temp_db):
        assert not temp_db.exists()
        assert await db.list_positions() == []
        assert temp_db.exists()

    async def test_tests_are_isolated_from_each_other(self, temp_db):
        # If isolation leaked, a prior test's removal of AAPL would show up here.
        assert await db.list_watchlist() == db.DEFAULT_WATCHLIST
        assert await db.get_cash_balance() == db.DEFAULT_CASH_BALANCE


class TestConnect:
    async def test_connect_yields_row_factory(self, temp_db):
        async with db.connect() as conn:
            async with conn.execute("SELECT cash_balance FROM users_profile") as cursor:
                row = await cursor.fetchone()
        assert row["cash_balance"] == db.DEFAULT_CASH_BALANCE

    async def test_get_cash_balance_raises_for_unknown_user(self, temp_db):
        with pytest.raises(ValueError, match="No user profile"):
            await db.get_cash_balance(user_id="nobody")
