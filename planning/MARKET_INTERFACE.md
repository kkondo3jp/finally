# Market Data Interface Design

Unified Python interface for market data in FinAlly: two implementations (GBM simulator and Massive API) behind one abstract interface, so SSE streaming, portfolio valuation, and trade execution never know or care which source is active.

This document is grounded in the code actually implemented and tested in `backend/app/market/` (see `planning/MARKET_DATA_SUMMARY.md` for the test/coverage summary) — it is not a speculative sketch. Where the implementation has a known bug, it's called out rather than papered over; see §8.

## 1. Core Data Model

```python
# app/market/models.py
from dataclasses import dataclass, field
import time

@dataclass(frozen=True, slots=True)
class PriceUpdate:
    """Immutable snapshot of a single ticker's price at a point in time."""
    ticker: str
    price: float
    previous_price: float
    timestamp: float = field(default_factory=time.time)   # Unix seconds

    @property
    def change(self) -> float:
        return round(self.price - self.previous_price, 4)

    @property
    def change_percent(self) -> float:
        if self.previous_price == 0:
            return 0.0
        return round((self.price - self.previous_price) / self.previous_price * 100, 4)

    @property
    def direction(self) -> str:
        if self.price > self.previous_price:
            return "up"
        elif self.price < self.previous_price:
            return "down"
        return "flat"

    def to_dict(self) -> dict:
        """Serialize for JSON / SSE transmission."""
        return {
            "ticker": self.ticker,
            "price": self.price,
            "previous_price": self.previous_price,
            "timestamp": self.timestamp,
            "change": self.change,
            "change_percent": self.change_percent,
            "direction": self.direction,
        }
```

Design choice worth calling out: `change`, `change_percent`, and `direction` are **computed properties**, not stored fields. This keeps `PriceUpdate` construction to three real inputs (`ticker`, `price`, `previous_price`) with no risk of the derived fields drifting out of sync with the source values — there's exactly one place (`price - previous_price`) that can disagree with itself.

`PriceUpdate` is the only structure that leaves the market data layer. Everything downstream — SSE payloads, portfolio valuation, trade execution — works with `PriceUpdate` objects or `.to_dict()` output.

## 2. Abstract Interface

```python
# app/market/interface.py
from abc import ABC, abstractmethod

class MarketDataSource(ABC):
    """Contract for market data providers.

    Implementations push price updates into a shared PriceCache on their own
    schedule. Downstream code never calls the data source directly for prices —
    it reads from the cache.
    """

    @abstractmethod
    async def start(self, tickers: list[str]) -> None:
        """Begin producing price updates. Starts a background task. Call once."""

    @abstractmethod
    async def stop(self) -> None:
        """Stop the background task and release resources. Safe to call multiple times."""

    @abstractmethod
    async def add_ticker(self, ticker: str) -> None:
        """Add a ticker to the active set. No-op if already present."""

    @abstractmethod
    async def remove_ticker(self, ticker: str) -> None:
        """Remove a ticker from the active set and from the PriceCache. No-op if absent."""

    @abstractmethod
    def get_tickers(self) -> list[str]:
        """Return the current list of actively tracked tickers."""
```

Note `get_tickers()` is deliberately synchronous — it's a cheap in-memory read on both implementations, and making it `async` for no reason would force `await` at every call site.

The interface does **not** return prices directly from any method — both implementations write into a shared `PriceCache`, and everything downstream reads from that cache. This decouples "how fast can we produce updates" (simulator: 500ms; Massive: 15s on free tier) from "how fast do clients see updates" (SSE reads the cache on its own cadence, see §6).

## 3. Price Cache

Thread-safe in-memory store. Exactly one data source writes to it at a time (simulator XOR Massive, chosen at startup); many readers (SSE handler, portfolio valuation, trade execution) read concurrently.

```python
# app/market/cache.py
from threading import Lock
from .models import PriceUpdate
import time

class PriceCache:
    def __init__(self) -> None:
        self._prices: dict[str, PriceUpdate] = {}
        self._lock = Lock()
        self._version: int = 0   # bumped on every update; lets SSE detect "anything changed?" cheaply

    def update(self, ticker: str, price: float, timestamp: float | None = None) -> PriceUpdate:
        with self._lock:
            ts = timestamp or time.time()
            prev = self._prices.get(ticker)
            previous_price = prev.price if prev else price   # first update: flat (no prior reference)

            update = PriceUpdate(
                ticker=ticker,
                price=round(price, 2),
                previous_price=round(previous_price, 2),
                timestamp=ts,
            )
            self._prices[ticker] = update
            self._version += 1
            return update

    def get(self, ticker: str) -> PriceUpdate | None: ...
    def get_price(self, ticker: str) -> float | None: ...      # convenience: just the float
    def get_all(self) -> dict[str, PriceUpdate]: ...            # shallow copy, safe to iterate outside the lock
    def remove(self, ticker: str) -> None: ...

    @property
    def version(self) -> int: ...                                # monotonic counter for SSE change detection
```

Threading note: this is a plain `threading.Lock`, not an `asyncio.Lock`, because writers may run price generation math (simulator) or a thread-offloaded HTTP call (Massive, via `asyncio.to_thread`) that isn't itself async-native. A regular lock held only for the brief dict-mutation critical section is correct and simpler than coordinating an asyncio lock across a thread boundary.

## 4. Factory Function

Selects the implementation at startup based on environment — the one place in the codebase that branches on `MASSIVE_API_KEY`.

```python
# app/market/factory.py
import os
from .cache import PriceCache
from .interface import MarketDataSource
from .massive_client import MassiveDataSource
from .simulator import SimulatorDataSource

def create_market_data_source(price_cache: PriceCache) -> MarketDataSource:
    api_key = os.environ.get("MASSIVE_API_KEY", "").strip()
    if api_key:
        return MassiveDataSource(api_key=api_key, price_cache=price_cache)
    else:
        return SimulatorDataSource(price_cache=price_cache)
```

Returns an **unstarted** source — the caller is responsible for `await source.start(tickers)` at app startup and `await source.stop()` at shutdown.

## 5. The Two Implementations

### 5.1 `SimulatorDataSource`

Wraps `GBMSimulator` (full math and correlation model in `planning/MARKET_SIMULATOR.md`) in an asyncio loop.

```python
class SimulatorDataSource(MarketDataSource):
    def __init__(self, price_cache: PriceCache, update_interval: float = 0.5,
                 event_probability: float = 0.001) -> None:
        ...

    async def start(self, tickers: list[str]) -> None:
        self._sim = GBMSimulator(tickers=tickers, event_probability=self._event_prob)
        # Seed the cache immediately so SSE has data before the first tick
        for ticker in tickers:
            price = self._sim.get_price(ticker)
            if price is not None:
                self._cache.update(ticker=ticker, price=price)
        self._task = asyncio.create_task(self._run_loop(), name="simulator-loop")

    async def _run_loop(self) -> None:
        while True:
            try:
                prices = self._sim.step()
                for ticker, price in prices.items():
                    self._cache.update(ticker=ticker, price=price)
            except Exception:
                logger.exception("Simulator step failed")   # never let one bad step kill the loop
            await asyncio.sleep(self._interval)
```

Two details worth keeping: the cache is **seeded synchronously in `start()`**, before the background task even runs, so a client connecting to SSE immediately after startup sees prices right away instead of waiting up to 500ms for the first tick. And the loop's `try/except Exception` around `step()` means a transient numerical hiccup logs and continues rather than silently killing the whole price feed.

### 5.2 `MassiveDataSource`

Polls `get_snapshot_all()` on a timer (see `planning/MASSIVE_API.md` §5 for the full endpoint reference).

```python
class MassiveDataSource(MarketDataSource):
    def __init__(self, api_key: str, price_cache: PriceCache, poll_interval: float = 15.0) -> None:
        ...

    async def start(self, tickers: list[str]) -> None:
        self._client = RESTClient(api_key=self._api_key)
        self._tickers = list(tickers)
        await self._poll_once()   # immediate first poll — cache has data right away, no 15s wait
        self._task = asyncio.create_task(self._poll_loop(), name="massive-poller")

    async def _poll_once(self) -> None:
        if not self._tickers or not self._client:
            return
        try:
            snapshots = await asyncio.to_thread(self._fetch_snapshots)   # sync client off the event loop
            for snap in snapshots:
                try:
                    price = snap.last_trade.price
                    timestamp = snap.last_trade.sip_timestamp / 1_000_000_000  # ns -> seconds
                    self._cache.update(ticker=snap.ticker, price=price, timestamp=timestamp)
                except (AttributeError, TypeError) as e:
                    logger.warning("Skipping snapshot for %s: %s", getattr(snap, "ticker", "???"), e)
        except Exception as e:
            logger.error("Massive poll failed: %s", e)   # retried on next interval, never crashes the app
```

Same shape as the simulator: immediate seed on `start()`, a defensive `try/except` around both the whole poll (network/auth failures) and each individual snapshot (malformed/missing data for one ticker shouldn't drop the rest).

## 6. Integration with SSE

```python
# app/market/stream.py
def create_stream_router(price_cache: PriceCache) -> APIRouter:
    @router.get("/prices")
    async def stream_prices(request: Request) -> StreamingResponse:
        return StreamingResponse(_generate_events(price_cache, request), media_type="text/event-stream", ...)
    return router

async def _generate_events(price_cache: PriceCache, request: Request, interval: float = 0.5):
    last_version = -1
    while True:
        if await request.is_disconnected():
            break
        current_version = price_cache.version
        if current_version != last_version:            # skip the write if nothing changed since last tick
            last_version = current_version
            prices = price_cache.get_all()
            if prices:
                yield f"data: {json.dumps({t: u.to_dict() for t, u in prices.items()})}\n\n"
        await asyncio.sleep(interval)
```

The version counter means SSE polls the cache every 500ms regardless of source, but only actually serializes and pushes a payload when `PriceCache.version` has moved — so a Massive-backed deployment polling every 15s doesn't push 30 identical no-op frames between real updates.

## 7. File Structure (as implemented)

```
backend/
  app/
    market/
      __init__.py          # public exports: PriceCache, PriceUpdate, MarketDataSource, create_market_data_source, create_stream_router
      models.py             # PriceUpdate
      interface.py           # MarketDataSource ABC
      cache.py               # PriceCache
      factory.py             # create_market_data_source()
      simulator.py            # GBMSimulator + SimulatorDataSource
      seed_prices.py           # SEED_PRICES, TICKER_PARAMS, correlation constants
      massive_client.py         # MassiveDataSource
      stream.py                  # SSE router factory
```

## 8. Known Issue

`MassiveDataSource._poll_once()` extracts `snap.last_trade.sip_timestamp` — the real Massive `LastTrade` model has no plain `.timestamp` attribute (see `planning/MASSIVE_API.md` §4.1). **The currently checked-in code at `massive_client.py:103` uses `snap.last_trade.timestamp / 1000.0`, which does not exist on the model and raises `AttributeError` on every poll.** Because it's caught by the surrounding `except (AttributeError, TypeError)` and only logged as a warning, this fails silently: with `MASSIVE_API_KEY` set, the app runs without errors but the price cache never receives real data. This was not caught by the existing test suite because Massive tests mock the client (`test_massive.py`, 56% coverage on `massive_client.py` — the untested lines are exactly this code path). Recommended fix: `snap.last_trade.sip_timestamp / 1_000_000_000`.

## 9. Lifecycle

1. **App startup**: `cache = PriceCache()`; `source = create_market_data_source(cache)`; `await source.start(initial_tickers)`
2. **Watchlist changes**: `await source.add_ticker(t)` / `await source.remove_ticker(t)`
3. **SSE streaming**: reads `PriceCache.get_all()` every 500ms, gated by `version`
4. **Trade execution / portfolio valuation**: reads `PriceCache.get_price(ticker)` synchronously
5. **App shutdown**: `await source.stop()`
