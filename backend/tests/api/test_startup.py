"""Tests for lifespan helpers in app.main."""

from app import db
from app.main import _tickers_to_track


async def test_startup_tracks_watchlist_plus_held_tickers():
    await db.upsert_position("SNOW", quantity=3, avg_cost=150.0)
    await db.remove_watchlist_ticker("AAPL")

    tickers = await _tickers_to_track()

    assert "SNOW" in tickers
    assert "AAPL" not in tickers
    assert tickers.count("MSFT") == 1
