"""Fixtures for API tests: isolated database, fresh state, and deterministic prices."""

import pytest
from fastapi.testclient import TestClient

from app import db, state
from app.main import app
from app.market.interface import MarketDataSource

SEEDED_PRICES = {
    "AAPL": 190.00,
    "GOOGL": 175.00,
    "MSFT": 420.00,
    "AMZN": 185.00,
    "TSLA": 250.00,
    "NVDA": 900.00,
    "META": 500.00,
    "JPM": 200.00,
    "V": 280.00,
    "NFLX": 600.00,
}


class FakeMarketDataSource(MarketDataSource):
    """Records lifecycle calls and writes fixed prices — no background task, no randomness."""

    def __init__(self, price_cache, tickers=None):
        self._cache = price_cache
        self._tickers: list[str] = list(tickers or [])
        self.started = False
        self.stopped = False

    async def start(self, tickers):
        self.started = True
        for ticker in tickers:
            await self.add_ticker(ticker)

    async def stop(self):
        self.stopped = True

    async def add_ticker(self, ticker):
        if ticker not in self._tickers:
            self._tickers.append(ticker)
        self._cache.update(ticker, SEEDED_PRICES.get(ticker, 100.00))

    async def remove_ticker(self, ticker):
        if ticker in self._tickers:
            self._tickers.remove(ticker)
        self._cache.remove(ticker)

    def get_tickers(self):
        return list(self._tickers)


@pytest.fixture(autouse=True)
def temp_db(tmp_path, monkeypatch):
    monkeypatch.delenv(db.DB_PATH_ENV_VAR, raising=False)
    db.reset_initialization_state()
    db.set_db_path(tmp_path / "finally.db")
    yield
    db.set_db_path(None)
    db.reset_initialization_state()


@pytest.fixture(autouse=True)
def market(temp_db):
    """Fresh price cache seeded with the default watchlist, plus a fake data source."""
    state.reset_state()
    cache = state.get_price_cache()
    source = FakeMarketDataSource(cache, tickers=list(SEEDED_PRICES))
    state.set_market_source(source)
    for ticker, price in SEEDED_PRICES.items():
        cache.update(ticker, price)
    yield source
    state.reset_state()


@pytest.fixture
def client(market):
    """TestClient without lifespan — the database initializes itself lazily."""
    return TestClient(app)
