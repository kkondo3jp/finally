"""Tests for the repository functions."""

import sqlite3

import pytest

from app import db


class TestCash:
    async def test_default_balance(self, temp_db):
        assert await db.get_cash_balance() == 10000.0

    async def test_set_and_get(self, temp_db):
        assert await db.set_cash_balance(1234.56) == 1234.56
        assert await db.get_cash_balance() == 1234.56

    async def test_set_creates_profile_for_new_user(self, temp_db):
        await db.set_cash_balance(500.0, user_id="alice")
        assert await db.get_cash_balance(user_id="alice") == 500.0
        assert await db.get_cash_balance() == 10000.0

    async def test_get_user_profile(self, temp_db):
        profile = await db.get_user_profile()
        assert profile.id == "default"
        assert profile.cash_balance == 10000.0
        assert profile.created_at
        assert await db.get_user_profile(user_id="nobody") is None


class TestWatchlist:
    async def test_seeded_order_is_preserved(self, temp_db):
        assert await db.list_watchlist() == [
            "AAPL",
            "GOOGL",
            "MSFT",
            "AMZN",
            "TSLA",
            "NVDA",
            "META",
            "JPM",
            "V",
            "NFLX",
        ]

    async def test_add(self, temp_db):
        assert await db.add_watchlist_ticker("PYPL") is True
        assert "PYPL" in await db.list_watchlist()

    async def test_add_normalizes_case_and_whitespace(self, temp_db):
        await db.add_watchlist_ticker("  pypl ")
        assert "PYPL" in await db.list_watchlist()

    async def test_add_duplicate_is_a_noop(self, temp_db):
        assert await db.add_watchlist_ticker("aapl") is False
        assert (await db.list_watchlist()).count("AAPL") == 1

    async def test_remove(self, temp_db):
        assert await db.remove_watchlist_ticker("AAPL") is True
        assert "AAPL" not in await db.list_watchlist()

    async def test_remove_unknown_returns_false(self, temp_db):
        assert await db.remove_watchlist_ticker("ZZZZ") is False

    async def test_uniqueness_constraint_is_enforced_in_sql(self, temp_db):
        await db.initialize()
        with sqlite3.connect(temp_db) as conn, pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO watchlist (id, user_id, ticker, added_at) VALUES (?, ?, ?, ?)",
                ("dup", "default", "AAPL", "2026-01-01T00:00:00+00:00"),
            )

    async def test_entries_carry_metadata(self, temp_db):
        entries = await db.list_watchlist_entries()
        assert len(entries) == 10
        assert entries[0].ticker == "AAPL"
        assert entries[0].user_id == "default"
        assert entries[0].id and entries[0].added_at

    async def test_scoped_by_user(self, temp_db):
        await db.add_watchlist_ticker("PYPL", user_id="alice")
        assert await db.list_watchlist(user_id="alice") == ["PYPL"]
        assert "PYPL" not in await db.list_watchlist()


class TestPositions:
    async def test_starts_empty(self, temp_db):
        assert await db.list_positions() == []
        assert await db.get_position("AAPL") is None

    async def test_insert(self, temp_db):
        position = await db.upsert_position("AAPL", 10, 190.0)
        assert position.ticker == "AAPL"
        assert position.quantity == 10
        assert position.avg_cost == 190.0
        assert await db.list_positions() == [position]

    async def test_update_replaces_quantity_and_cost(self, temp_db):
        first = await db.upsert_position("AAPL", 10, 190.0)
        second = await db.upsert_position("AAPL", 15, 195.0)
        assert second.id == first.id
        assert (second.quantity, second.avg_cost) == (15, 195.0)
        assert len(await db.list_positions()) == 1

    async def test_fractional_quantities(self, temp_db):
        position = await db.upsert_position("NVDA", 0.5, 1200.25)
        assert position.quantity == 0.5

    async def test_zero_quantity_deletes(self, temp_db):
        await db.upsert_position("AAPL", 10, 190.0)
        assert await db.upsert_position("AAPL", 0, 190.0) is None
        assert await db.get_position("AAPL") is None

    async def test_negative_quantity_deletes(self, temp_db):
        await db.upsert_position("AAPL", 10, 190.0)
        assert await db.upsert_position("AAPL", -3, 190.0) is None
        assert await db.list_positions() == []

    async def test_zero_quantity_on_unknown_ticker_is_safe(self, temp_db):
        assert await db.upsert_position("ZZZZ", 0, 1.0) is None

    async def test_delete_position(self, temp_db):
        await db.upsert_position("AAPL", 10, 190.0)
        assert await db.delete_position("aapl") is True
        assert await db.delete_position("AAPL") is False

    async def test_normalizes_ticker(self, temp_db):
        await db.upsert_position(" aapl ", 10, 190.0)
        assert (await db.get_position("AAPL")).quantity == 10

    async def test_listed_alphabetically(self, temp_db):
        await db.upsert_position("TSLA", 1, 250.0)
        await db.upsert_position("AAPL", 1, 190.0)
        await db.upsert_position("MSFT", 1, 420.0)
        assert [p.ticker for p in await db.list_positions()] == ["AAPL", "MSFT", "TSLA"]

    async def test_uniqueness_constraint_is_enforced_in_sql(self, temp_db):
        await db.upsert_position("AAPL", 10, 190.0)
        with sqlite3.connect(temp_db) as conn, pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                """
                INSERT INTO positions (id, user_id, ticker, quantity, avg_cost, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                ("dup", "default", "AAPL", 1, 1.0, "2026-01-01T00:00:00+00:00"),
            )

    async def test_scoped_by_user(self, temp_db):
        await db.upsert_position("AAPL", 10, 190.0, user_id="alice")
        assert await db.list_positions() == []
        assert len(await db.list_positions(user_id="alice")) == 1


class TestTrades:
    async def test_record_and_list(self, temp_db):
        trade = await db.record_trade("AAPL", "buy", 10, 190.0)
        assert trade.side == "buy"
        assert trade.ticker == "AAPL"
        assert trade.quantity == 10
        assert trade.price == 190.0
        assert trade.executed_at
        assert await db.list_trades() == [trade]

    async def test_normalizes_ticker_and_side(self, temp_db):
        trade = await db.record_trade(" aapl ", "BUY", 1, 190.0)
        assert (trade.ticker, trade.side) == ("AAPL", "buy")

    async def test_rejects_invalid_side(self, temp_db):
        with pytest.raises(ValueError, match="side must be"):
            await db.record_trade("AAPL", "short", 1, 190.0)

    async def test_append_only_chronological_order(self, temp_db):
        for i in range(5):
            await db.record_trade("AAPL", "buy", i + 1, 190.0)
        assert [t.quantity for t in await db.list_trades()] == [1, 2, 3, 4, 5]

    async def test_limit_returns_most_recent_oldest_first(self, temp_db):
        for i in range(5):
            await db.record_trade("AAPL", "buy", i + 1, 190.0)
        assert [t.quantity for t in await db.list_trades(limit=2)] == [4, 5]

    async def test_scoped_by_user(self, temp_db):
        await db.record_trade("AAPL", "buy", 1, 190.0, user_id="alice")
        assert await db.list_trades() == []
        assert len(await db.list_trades(user_id="alice")) == 1


class TestSnapshots:
    async def test_record_and_list(self, temp_db):
        snapshot = await db.record_snapshot(10000.0)
        assert snapshot.total_value == 10000.0
        assert snapshot.recorded_at
        assert await db.list_snapshots() == [snapshot]

    async def test_starts_empty(self, temp_db):
        assert await db.list_snapshots() == []

    async def test_chronological_order(self, temp_db):
        for value in (10000.0, 10500.0, 9800.0):
            await db.record_snapshot(value)
        assert [s.total_value for s in await db.list_snapshots()] == [10000.0, 10500.0, 9800.0]

    async def test_limit_returns_most_recent_oldest_first(self, temp_db):
        for value in (1.0, 2.0, 3.0, 4.0):
            await db.record_snapshot(value)
        assert [s.total_value for s in await db.list_snapshots(limit=2)] == [3.0, 4.0]

    async def test_scoped_by_user(self, temp_db):
        await db.record_snapshot(1.0, user_id="alice")
        assert await db.list_snapshots() == []
        assert len(await db.list_snapshots(user_id="alice")) == 1


class TestChatMessages:
    async def test_add_and_list(self, temp_db):
        message = await db.add_chat_message("user", "What should I buy?")
        assert message.role == "user"
        assert message.content == "What should I buy?"
        assert message.actions is None
        assert await db.list_chat_messages() == [message]

    async def test_actions_round_trip_as_json(self, temp_db):
        actions = {"trades": [{"ticker": "AAPL", "side": "buy", "quantity": 10}]}
        await db.add_chat_message("assistant", "Bought 10 AAPL.", actions=actions)
        stored = (await db.list_chat_messages())[0]
        assert stored.actions == actions

    async def test_rejects_invalid_role(self, temp_db):
        with pytest.raises(ValueError, match="role must be"):
            await db.add_chat_message("system", "nope")

    async def test_chronological_order(self, temp_db):
        for i in range(4):
            await db.add_chat_message("user", f"msg {i}")
        assert [m.content for m in await db.list_chat_messages()] == [
            "msg 0",
            "msg 1",
            "msg 2",
            "msg 3",
        ]

    async def test_limit_returns_most_recent_oldest_first(self, temp_db):
        for i in range(4):
            await db.add_chat_message("user", f"msg {i}")
        assert [m.content for m in await db.list_chat_messages(limit=2)] == ["msg 2", "msg 3"]

    async def test_scoped_by_user(self, temp_db):
        await db.add_chat_message("user", "hi", user_id="alice")
        assert await db.list_chat_messages() == []
        assert len(await db.list_chat_messages(user_id="alice")) == 1


class TestModelSerialization:
    async def test_to_dict_shapes(self, temp_db):
        position = await db.upsert_position("AAPL", 10, 190.0)
        assert set(position.to_dict()) == {
            "id",
            "user_id",
            "ticker",
            "quantity",
            "avg_cost",
            "updated_at",
        }
        trade = await db.record_trade("AAPL", "buy", 10, 190.0)
        assert trade.to_dict()["side"] == "buy"
        message = await db.add_chat_message("assistant", "hi", actions={"trades": []})
        assert message.to_dict()["actions"] == {"trades": []}
