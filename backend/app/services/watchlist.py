"""Watchlist management — keeps the database, the market data source, and the cache in sync."""

from __future__ import annotations

from app import db
from app.db.models import DEFAULT_USER_ID
from app.state import get_market_source, get_price_cache


class InvalidTickerError(Exception):
    """Ticker is blank or not a plausible symbol. Message is user-facing."""


def normalize_ticker(ticker: str) -> str:
    normalized = ticker.strip().upper()
    if not normalized or not normalized.isalnum() or len(normalized) > 10:
        raise InvalidTickerError(f"Invalid ticker: {ticker!r}")
    return normalized


async def get_watchlist(user_id: str = DEFAULT_USER_ID) -> list[dict]:
    """Watchlist tickers with their latest cached prices (null fields until the first tick)."""
    prices = get_price_cache().get_all()
    entries = []
    for ticker in await db.list_watchlist(user_id):
        update = prices.get(ticker)
        entries.append(
            update.to_dict()
            if update
            else {
                "ticker": ticker,
                "price": None,
                "previous_price": None,
                "timestamp": None,
                "change": None,
                "change_percent": None,
                "direction": "flat",
            }
        )
    return entries


async def add_to_watchlist(ticker: str, user_id: str = DEFAULT_USER_ID) -> bool:
    """Add a ticker and start streaming it. Returns False if it was already watched."""
    symbol = normalize_ticker(ticker)
    added = await db.add_watchlist_ticker(symbol, user_id)
    if added:
        source = get_market_source()
        if source is not None:
            await source.add_ticker(symbol)
    return added


async def remove_from_watchlist(ticker: str, user_id: str = DEFAULT_USER_ID) -> bool:
    """Remove a ticker from the watchlist. Returns False if it wasn't watched.

    An open position keeps streaming after its ticker leaves the watchlist —
    otherwise it would have no price, freezing its P&L and blocking the sell.
    """
    symbol = normalize_ticker(ticker)
    removed = await db.remove_watchlist_ticker(symbol, user_id)
    if removed and not await has_open_position(symbol, user_id):
        source = get_market_source()
        if source is not None:
            await source.remove_ticker(symbol)
        get_price_cache().remove(symbol)
    return removed


async def has_open_position(ticker: str, user_id: str = DEFAULT_USER_ID) -> bool:
    position = await db.get_position(ticker, user_id)
    return position is not None and position.quantity > 0
