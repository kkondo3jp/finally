"""Tests for POST /api/chat, running entirely in LLM_MOCK mode (no network)."""

import pytest

from app import db, state
from app.llm import mock


@pytest.fixture(autouse=True)
def mock_llm(monkeypatch):
    monkeypatch.setenv(mock.MOCK_ENV_VAR, "true")


def test_informational_message_returns_a_reply_with_no_actions(client):
    body = client.post("/api/chat", json={"message": "how am I doing?"}).json()

    assert body["trades"] == []
    assert body["watchlist_changes"] == []
    assert "$10,000.00" in body["message"]


def test_blank_message_is_rejected(client):
    assert client.post("/api/chat", json={"message": "   "}).status_code == 400


async def test_chat_persists_both_turns(client):
    client.post("/api/chat", json={"message": "hello there"})

    messages = await db.list_chat_messages()
    assert [(m.role, m.content) for m in messages][0] == ("user", "hello there")
    assert messages[1].role == "assistant"
    assert messages[1].actions == {"trades": [], "watchlist_changes": []}


def test_a_requested_trade_actually_executes(client):
    body = client.post("/api/chat", json={"message": "buy 5 AAPL"}).json()

    assert len(body["trades"]) == 1
    trade = body["trades"][0]
    assert trade["status"] == "executed"
    assert trade["summary"] == "BUY 5 AAPL @ $190.00 = $950.00"

    portfolio = client.get("/api/portfolio").json()
    assert portfolio["cash_balance"] == 9050.00
    assert portfolio["positions"][0]["ticker"] == "AAPL"
    assert portfolio["positions"][0]["quantity"] == 5


def test_a_failed_trade_is_surfaced_instead_of_crashing(client):
    body = client.post("/api/chat", json={"message": "buy 100 NVDA"})

    assert body.status_code == 200
    payload = body.json()
    assert payload["trades"][0]["status"] == "failed"
    assert "Insufficient funds" in payload["trades"][0]["error"]
    assert "Some actions could not be completed" in payload["message"]
    assert client.get("/api/portfolio").json()["cash_balance"] == 10000.00


async def test_a_failed_trade_still_records_the_assistant_turn(client):
    client.post("/api/chat", json={"message": "sell 3 META"})

    messages = await db.list_chat_messages()
    assert messages[-1].role == "assistant"
    assert messages[-1].actions["trades"][0]["status"] == "failed"


def test_watchlist_changes_are_applied(client, market):
    body = client.post("/api/chat", json={"message": "watch PYPL and unwatch NFLX"}).json()

    assert body["watchlist_changes"] == [
        {"ticker": "PYPL", "action": "add", "applied": True, "detail": None},
        {"ticker": "NFLX", "action": "remove", "applied": True, "detail": None},
    ]

    tickers = [e["ticker"] for e in client.get("/api/watchlist").json()["watchlist"]]
    assert "PYPL" in tickers
    assert "NFLX" not in tickers
    assert state.get_price_cache().get_price("PYPL") is not None


def test_a_redundant_watchlist_change_reports_why_nothing_happened(client):
    body = client.post("/api/chat", json={"message": "watch AAPL"}).json()

    assert body["watchlist_changes"][0]["applied"] is False
    assert body["watchlist_changes"][0]["detail"] == "already on the watchlist"


def test_adding_then_trading_a_new_ticker_works_in_one_turn(client):
    body = client.post("/api/chat", json={"message": "watch PYPL then buy 2 PYPL"}).json()

    assert body["watchlist_changes"][0]["applied"] is True
    assert body["trades"][0]["status"] == "executed"
    assert body["trades"][0]["ticker"] == "PYPL"
