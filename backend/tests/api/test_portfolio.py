"""Tests for /api/portfolio endpoints."""

import pytest

from app import db, state


def test_fresh_portfolio_shape(client):
    body = client.get("/api/portfolio").json()

    assert body["cash_balance"] == 10000.0
    assert body["positions"] == []
    assert body["total_value"] == 10000.0
    assert body["unrealized_pnl"] == 0.0


def test_buy_debits_cash_and_creates_position(client):
    response = client.post(
        "/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 10, "side": "buy"}
    )

    assert response.status_code == 200
    result = response.json()
    assert result["price"] == 190.0
    assert result["total"] == 1900.0
    assert result["cash_balance"] == 8100.0
    assert result["position"]["quantity"] == 10

    portfolio = client.get("/api/portfolio").json()
    assert portfolio["cash_balance"] == 8100.0
    assert len(portfolio["positions"]) == 1
    position = portfolio["positions"][0]
    assert position["ticker"] == "AAPL"
    assert position["avg_cost"] == 190.0
    assert position["market_value"] == 1900.0
    assert portfolio["total_value"] == 10000.0


def test_buy_averages_cost_across_fills(client):
    client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 10, "side": "buy"})
    state.get_price_cache().update("AAPL", 210.00)
    client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 10, "side": "buy"})

    position = client.get("/api/portfolio").json()["positions"][0]
    assert position["quantity"] == 20
    assert position["avg_cost"] == 200.0
    assert position["unrealized_pnl"] == 200.0
    assert position["unrealized_pnl_percent"] == 5.0


def test_buy_with_insufficient_funds_is_rejected(client):
    response = client.post(
        "/api/portfolio/trade", json={"ticker": "NVDA", "quantity": 100, "side": "buy"}
    )

    assert response.status_code == 400
    assert "Insufficient funds" in response.json()["detail"]
    assert client.get("/api/portfolio").json()["cash_balance"] == 10000.0


def test_sell_credits_cash_and_reduces_position(client):
    client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 10, "side": "buy"})
    state.get_price_cache().update("AAPL", 200.00)

    response = client.post(
        "/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 4, "side": "sell"}
    )

    assert response.status_code == 200
    assert response.json()["cash_balance"] == 8900.0

    portfolio = client.get("/api/portfolio").json()
    assert portfolio["positions"][0]["quantity"] == 6
    assert portfolio["positions"][0]["avg_cost"] == 190.0


def test_selling_entire_position_removes_it(client):
    client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 10, "side": "buy"})
    response = client.post(
        "/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 10, "side": "sell"}
    )

    assert response.json()["position"] is None
    portfolio = client.get("/api/portfolio").json()
    assert portfolio["positions"] == []
    assert portfolio["cash_balance"] == 10000.0


def test_sell_more_than_held_is_rejected(client):
    client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 5, "side": "buy"})

    response = client.post(
        "/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 6, "side": "sell"}
    )

    assert response.status_code == 400
    assert "Insufficient shares" in response.json()["detail"]
    assert client.get("/api/portfolio").json()["positions"][0]["quantity"] == 5


def test_sell_without_position_is_rejected(client):
    response = client.post(
        "/api/portfolio/trade", json={"ticker": "TSLA", "quantity": 1, "side": "sell"}
    )

    assert response.status_code == 400
    assert "Insufficient shares" in response.json()["detail"]


@pytest.mark.parametrize(
    "payload",
    [
        {"ticker": "AAPL", "quantity": 0, "side": "buy"},
        {"ticker": "AAPL", "quantity": -5, "side": "buy"},
        {"ticker": "AAPL", "quantity": 1, "side": "hold"},
        {"ticker": "", "quantity": 1, "side": "buy"},
    ],
)
def test_invalid_trade_requests_return_400(client, payload):
    assert client.post("/api/portfolio/trade", json=payload).status_code == 400


def test_trade_in_untracked_ticker_is_rejected(client):
    response = client.post(
        "/api/portfolio/trade", json={"ticker": "ZZZZ", "quantity": 1, "side": "buy"}
    )

    assert response.status_code == 400
    assert "No live price" in response.json()["detail"]


def test_ticker_and_side_are_case_insensitive(client):
    response = client.post(
        "/api/portfolio/trade", json={"ticker": "aapl", "quantity": 1, "side": "BUY"}
    )

    assert response.status_code == 200
    assert response.json()["ticker"] == "AAPL"
    assert response.json()["side"] == "buy"


def test_fractional_shares_are_supported(client):
    response = client.post(
        "/api/portfolio/trade", json={"ticker": "NVDA", "quantity": 0.5, "side": "buy"}
    )

    assert response.status_code == 200
    assert response.json()["total"] == 450.0
    assert client.get("/api/portfolio").json()["positions"][0]["quantity"] == 0.5


def test_history_is_empty_before_any_trade(client):
    assert client.get("/api/portfolio/history").json() == {"snapshots": []}


def test_each_trade_records_a_snapshot(client):
    client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 10, "side": "buy"})
    client.post("/api/portfolio/trade", json={"ticker": "MSFT", "quantity": 1, "side": "buy"})

    snapshots = client.get("/api/portfolio/history").json()["snapshots"]
    assert len(snapshots) == 2
    assert all(s["total_value"] == 10000.0 for s in snapshots)
    assert all("recorded_at" in s for s in snapshots)


async def test_positions_fall_back_to_cost_basis_without_a_price(client):
    client.post("/api/portfolio/trade", json={"ticker": "AAPL", "quantity": 10, "side": "buy"})
    state.get_price_cache().remove("AAPL")

    position = client.get("/api/portfolio").json()["positions"][0]
    assert position["current_price"] == 190.0
    assert position["unrealized_pnl"] == 0.0
    assert await db.get_position("AAPL") is not None
