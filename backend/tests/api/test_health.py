"""Tests for /api/health."""

from app import state


def test_health_reports_market_data_status(client):
    body = client.get("/api/health").json()

    assert body["status"] == "ok"
    assert body["market_data_connected"] is True
    assert body["tickers_tracked"] == 10


def test_health_reports_disconnected_market_data(client):
    state.set_market_source(None)

    assert client.get("/api/health").json()["market_data_connected"] is False
