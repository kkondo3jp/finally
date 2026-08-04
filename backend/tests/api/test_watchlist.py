"""Tests for /api/watchlist endpoints."""

from app import db, state
from app.db.schema import DEFAULT_WATCHLIST


def test_default_watchlist_is_returned_with_prices(client):
    entries = client.get("/api/watchlist").json()["watchlist"]

    assert [e["ticker"] for e in entries] == list(DEFAULT_WATCHLIST)
    assert all(e["price"] > 0 for e in entries)
    assert entries[0]["direction"] in ("up", "down", "flat")


def test_add_ticker_persists_and_starts_streaming(client, market):
    response = client.post("/api/watchlist", json={"ticker": "pypl"})

    assert response.status_code == 200
    body = response.json()
    assert body["added"] is True
    assert "PYPL" in [e["ticker"] for e in body["watchlist"]]
    assert "PYPL" in market.get_tickers()
    assert state.get_price_cache().get_price("PYPL") is not None


def test_adding_an_existing_ticker_is_a_no_op(client):
    body = client.post("/api/watchlist", json={"ticker": "AAPL"}).json()

    assert body["added"] is False
    tickers = [e["ticker"] for e in body["watchlist"]]
    assert tickers.count("AAPL") == 1


def test_remove_ticker_clears_db_cache_and_source(client, market):
    response = client.delete("/api/watchlist/AAPL")

    assert response.status_code == 200
    assert "AAPL" not in [e["ticker"] for e in response.json()["watchlist"]]
    assert "AAPL" not in market.get_tickers()
    assert state.get_price_cache().get_price("AAPL") is None


def test_held_ticker_keeps_streaming_after_leaving_the_watchlist(client, market):
    """Regression: unwatching a ticker used to strand its position — unpriceable and unsellable."""
    client.post("/api/portfolio/trade", json={"ticker": "META", "quantity": 1, "side": "buy"})

    response = client.delete("/api/watchlist/META")
    assert response.status_code == 200
    assert "META" not in [e["ticker"] for e in response.json()["watchlist"]]
    assert "META" in market.get_tickers()
    assert state.get_price_cache().get_price("META") == 500.0

    # P&L keeps tracking the live price instead of freezing at the cost basis.
    state.get_price_cache().update("META", 550.00)
    position = client.get("/api/portfolio").json()["positions"][0]
    assert position["current_price"] == 550.0
    assert position["unrealized_pnl"] == 50.0

    sell = client.post(
        "/api/portfolio/trade", json={"ticker": "META", "quantity": 1, "side": "sell"}
    )
    assert sell.status_code == 200
    assert sell.json()["price"] == 550.0
    assert client.get("/api/portfolio").json()["positions"] == []


def test_removing_a_ticker_with_no_position_still_stops_streaming(client, market):
    client.delete("/api/watchlist/META")

    assert "META" not in market.get_tickers()
    assert state.get_price_cache().get_price("META") is None


def test_removing_an_unwatched_ticker_returns_404(client):
    assert client.delete("/api/watchlist/PYPL").status_code == 404


def test_invalid_tickers_are_rejected(client):
    assert client.post("/api/watchlist", json={"ticker": "  "}).status_code == 400
    assert client.post("/api/watchlist", json={"ticker": "BRK.B"}).status_code == 400
    assert client.delete("/api/watchlist/@@@").status_code == 400


async def test_ticker_without_a_price_yet_is_listed_with_nulls(client):
    await db.add_watchlist_ticker("SNOW")

    entry = next(e for e in client.get("/api/watchlist").json()["watchlist"] if e["ticker"] == "SNOW")
    assert entry["price"] is None
    assert entry["direction"] == "flat"
