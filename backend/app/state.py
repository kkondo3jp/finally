"""Process-wide handles to the shared market data objects.

Every module that needs live prices — the trade endpoint, the SSE stream, the
portfolio valuation, the LLM chat auto-execution — must read from the *same*
PriceCache. Rather than threading it through constructors, it lives here as a
lazily created singleton:

    from app.state import get_price_cache, get_market_source

`get_price_cache()` always returns the one cache the running app writes into.
`get_market_source()` returns None until the FastAPI lifespan has created it,
so callers that only need the watchlist to stay in sync must tolerate None.
"""

from __future__ import annotations

from .market.cache import PriceCache
from .market.interface import MarketDataSource

_price_cache: PriceCache | None = None
_market_source: MarketDataSource | None = None


def get_price_cache() -> PriceCache:
    """The shared PriceCache, created on first access."""
    global _price_cache
    if _price_cache is None:
        _price_cache = PriceCache()
    return _price_cache


def get_market_source() -> MarketDataSource | None:
    """The running market data source, or None before startup."""
    return _market_source


def set_market_source(source: MarketDataSource | None) -> None:
    global _market_source
    _market_source = source


def reset_state() -> None:
    """Drop both singletons. For tests."""
    global _price_cache, _market_source
    _price_cache = None
    _market_source = None
