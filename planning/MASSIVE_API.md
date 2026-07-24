# Massive API Reference (formerly Polygon.io)

Verified reference documentation for the Massive REST API and its official Python client, as used by FinAlly's market data subsystem (`backend/app/market/massive_client.py`). Every endpoint path, parameter, response field, and Python attribute name below was checked against the live docs at `massive.com/docs` and the client source at `github.com/massive-com/client-python` (package `massive`, currently `v2.2.0`) — not reconstructed from memory.

## 1. Company & Rebrand

Polygon.io rebranded to **Massive** on **October 30, 2025**. Practical consequences for us:

- New base URL: `https://api.massive.com` (legacy `https://api.polygon.io` remains supported for backward compatibility, but new code should use the new host — it's the client's default)
- New PyPI/package name: `massive` (was `polygon-api-client`); `pip install -U massive` / `uv add massive`
- Same underlying data, same REST shape — this is a rename, not a rewrite
- Docs now live at `massive.com/docs`; the GitHub org is `massive-com`

## 2. Auth & Setup

- **Auth**: `Authorization: Bearer <API_KEY>` header. The Python client sets this automatically.
- **Env var**: `MASSIVE_API_KEY` — `RESTClient()` reads it automatically if `api_key` isn't passed explicitly (confirmed in `massive/rest/__init__.py`: `ENV_KEY = "MASSIVE_API_KEY"`). This matches the project's `.env` convention exactly, no translation needed.
- **Min Python**: 3.9+
- **Default client behavior**: 10s connect/read timeouts, 3 retries with backoff on `413/429/499/500/502/503/504`, base URL `https://api.massive.com`.

```python
from massive import RESTClient

# Reads MASSIVE_API_KEY from the environment automatically
client = RESTClient()

# Or pass explicitly
client = RESTClient(api_key="your_key_here")
```

## 3. Rate Limits

| Tier | Limit |
|------|-------|
| Free | 5 requests/minute |
| Paid (all tiers) | No hard cap; stay under ~100 req/s to avoid throttling |

For FinAlly: poll on a timer. Free tier → 15s interval. Paid tiers → 2-5s. This is exactly what `MassiveDataSource` in the codebase already does (`poll_interval: float = 15.0` default).

## 4. Endpoints Used in FinAlly

### 4.1 Snapshot — All Tickers (primary polling endpoint)

Gets current prices for multiple tickers in **one API call** — critical for staying under the free-tier rate limit when polling a whole watchlist.

**REST**: `GET /v2/snapshot/locale/us/markets/stocks/tickers?tickers=AAPL,GOOGL,MSFT`

Query params: `tickers` (comma-separated, optional — omit for the full market), `include_otc` (bool, default `false`).

**Python client** — `SnapshotClient.get_snapshot_all()`:

```python
from massive import RESTClient
from massive.rest.models import SnapshotMarketType

client = RESTClient()

snapshots = client.get_snapshot_all(
    market_type=SnapshotMarketType.STOCKS,
    tickers=["AAPL", "GOOGL", "MSFT", "AMZN", "TSLA"],
)

for snap in snapshots:
    print(f"{snap.ticker}: ${snap.last_trade.price}")
    print(f"  Day change: {snap.todays_change_percent}%")
    print(f"  Day OHLC: O={snap.day.open} H={snap.day.high} L={snap.day.low} C={snap.day.close}")
    print(f"  Prev close: {snap.prev_day.close}")
```

**Raw JSON response** (per ticker, under the `tickers` array):

```json
{
  "ticker": "AAPL",
  "day": { "o": 129.61, "h": 130.15, "l": 125.07, "c": 125.07, "v": 111237700, "vw": 127.35 },
  "prevDay": { "o": 128.0, "h": 130.0, "l": 127.5, "c": 129.61, "v": 90000000, "vw": 128.9 },
  "min": { "o": 125.1, "h": 125.2, "l": 125.0, "c": 125.07, "v": 270796, "vw": 125.1, "av": 28724441, "t": 1684428720000, "n": 762 },
  "lastTrade": { "T": "AAPL", "p": 125.07, "s": 100, "x": 10, "t": 1675190399000123456, "i": "4046", "c": [14, 41] },
  "lastQuote": { "P": 125.08, "p": 125.06, "S": 1000, "s": 500, "t": 1675190399500123456 },
  "todaysChange": -4.54,
  "todaysChangePerc": -3.50,
  "updated": 1675190399000123456
}
```

**Deserialized `TickerSnapshot` object — verified field names** (from `massive/rest/models/snapshot.py`):

| Attribute | Type | Source JSON key | Notes |
|---|---|---|---|
| `snap.ticker` | `str` | `ticker` | |
| `snap.day` | `Agg` | `day` | today's OHLCV so far |
| `snap.prev_day` | `Agg` | `prevDay` | **previous session's OHLCV** — this is where "previous close" comes from |
| `snap.min` | `MinuteSnapshot` | `min` | most recent minute bar |
| `snap.last_trade` | `LastTrade` | `lastTrade` | |
| `snap.last_quote` | `LastQuote` | `lastQuote` | |
| `snap.todays_change` | `float` | `todaysChange` | absolute $ change vs. previous close |
| `snap.todays_change_percent` | `float` | `todaysChangePerc` | **not** `snap.day.change_percent` — that field doesn't exist |
| `snap.updated` | `int` | `updated` | Unix **nanoseconds** |
| `snap.fair_market_value` | `float \| None` | `fmv` | only present on plans with FMV entitlement |

`Agg` (used for both `day` and `prev_day`) has: `open, high, low, close, volume, vwap, timestamp, transactions, otc`. **It has no `previous_close` or `change_percent` field** — those live one level up on `TickerSnapshot` (`todays_change_percent`) or on `prev_day.close`.

`LastTrade` has: `ticker, price, size, exchange, tape, conditions, correction, id, sip_timestamp, participant_timestamp, trf_timestamp, trf_id, fractional_size`. **There is no generic `.timestamp` attribute** — use `.sip_timestamp` (Unix **nanoseconds**, not milliseconds — divide by `1_000_000_000` to get seconds, not `1_000`).

> ⚠️ **Found during this research**: `backend/app/market/massive_client.py:103` currently does `snap.last_trade.timestamp / 1000.0`. `LastTrade` has no `timestamp` attribute, so this raises `AttributeError` on every real snapshot, which the surrounding `except (AttributeError, TypeError)` block silently swallows and logs as a warning. In practice this means **prices never update when `MASSIVE_API_KEY` is set** — every poll fails per-ticker and falls through. Fix: use `snap.last_trade.sip_timestamp / 1_000_000_000` (nanoseconds → seconds), not `/1000.0`.

`LastQuote` has: `ticker, bid_price, ask_price, bid_size, ask_size, bid_exchange, ask_exchange, tape, conditions, indicators, sip_timestamp, participant_timestamp, trf_timestamp` — note the source JSON keys are `p`/`P` (bid/ask price) and `s`/`S` (bid/ask size), but the deserialized attributes are `bid_price`/`ask_price` and `bid_size`/`ask_size`, **not** `.bid`/`.ask`.

### 4.2 Single Ticker Snapshot

For a detail view when the user clicks one ticker.

**REST**: `GET /v2/snapshot/locale/us/markets/stocks/tickers/{stocksTicker}`

**Python client**:
```python
snapshot = client.get_snapshot_ticker(
    market_type=SnapshotMarketType.STOCKS,
    ticker="AAPL",
)
print(f"Price: ${snapshot.last_trade.price}")
print(f"Bid/Ask: ${snapshot.last_quote.bid_price} / ${snapshot.last_quote.ask_price}")
print(f"Day range: ${snapshot.day.low} - ${snapshot.day.high}")
```

Same `TickerSnapshot` shape as above, just for one ticker (deserialized from the `ticker` key instead of `tickers`).

### 4.3 Previous Close

Prior trading day's OHLC. Useful for seeding "previous close" reference points independent of a live snapshot.

**REST**: `GET /v2/aggs/ticker/{ticker}/prev`

**Python client**:
```python
prev = client.get_previous_close_agg(ticker="AAPL")   # returns a list with one PreviousCloseAgg
for agg in prev:
    print(f"Previous close: ${agg.close}")
    print(f"OHLC: O={agg.open} H={agg.high} L={agg.low} C={agg.close}, Volume={agg.volume}")
```

`PreviousCloseAgg` fields: `ticker, open, high, low, close, volume, vwap, timestamp`.

### 4.4 Custom Bars (Aggregates)

Historical OHLCV bars over a date range — not needed for live polling, but the natural source for historical/chart data if the frontend chart area wants more than what accumulates from SSE.

**REST**: `GET /v2/aggs/ticker/{ticker}/range/{multiplier}/{timespan}/{from}/{to}`

**Python client**:
```python
aggs = client.get_aggs(
    ticker="AAPL",
    multiplier=1,
    timespan="day",       # "minute" | "hour" | "day" | "week" | "month" | "quarter" | "year"
    from_="2024-01-01",   # "from" is a Python keyword, hence the trailing underscore
    to="2024-01-31",
    limit=50000,           # max base aggregates queried; default 5000, hard cap 50000
)
for a in aggs:
    print(f"t={a.timestamp} O={a.open} H={a.high} L={a.low} C={a.close} V={a.volume}")
```

There are two client methods: `list_aggs(...)` (returns a lazily-paginated iterator — use for large ranges) and `get_aggs(...)` (returns a fully materialized `list[Agg]` — simpler for small ranges). Both hit the same endpoint.

### 4.5 Last Trade / Last Quote

Individual endpoints for the single most recent trade or NBBO quote, if a snapshot is more than you need.

```python
trade = client.get_last_trade(ticker="AAPL")     # GET /v2/last/trade/{ticker}
print(f"Last trade: ${trade.price} x {trade.size}")

quote = client.get_last_quote(ticker="AAPL")     # GET /v2/last/nbbo/{ticker}
print(f"Bid: ${quote.bid_price} x {quote.bid_size}")
print(f"Ask: ${quote.ask_price} x {quote.ask_size}")
```

## 5. How FinAlly Uses the API

The `MassiveDataSource` background poller:

1. Collects all tickers from the watchlist
2. Calls `get_snapshot_all()` with those tickers (one API call for the whole watchlist)
3. Extracts `snap.last_trade.price` and `snap.last_trade.sip_timestamp` from each snapshot (see the bug note in §4.1 — the current code uses the wrong attribute and unit)
4. Writes to the shared `PriceCache`
5. Sleeps for the poll interval (15s free tier / 2-5s paid), then repeats

```python
import asyncio
from massive import RESTClient
from massive.rest.models import SnapshotMarketType

async def poll_massive(api_key: str, get_tickers, price_cache, interval: float = 15.0):
    client = RESTClient(api_key=api_key)

    while True:
        tickers = get_tickers()
        if tickers:
            snapshots = await asyncio.to_thread(
                client.get_snapshot_all,
                market_type=SnapshotMarketType.STOCKS,
                tickers=tickers,
            )
            for snap in snapshots:
                if snap.last_trade and snap.last_trade.price is not None:
                    price_cache.update(
                        ticker=snap.ticker,
                        price=snap.last_trade.price,
                        timestamp=(snap.last_trade.sip_timestamp or 0) / 1_000_000_000,
                    )
        await asyncio.sleep(interval)
```

The client is **synchronous** (built on `urllib3`), so it must be run via `asyncio.to_thread(...)` inside an async app to avoid blocking the event loop — the existing `massive_client.py` already does this correctly.

## 6. Error Handling

- **401**: invalid API key
- **403**: plan doesn't include the endpoint (e.g., real-time data on a free/starter plan — you'll get delayed data or a permissions error depending on endpoint)
- **429**: rate limit exceeded (free tier: 5 req/min)
- **5xx**: server errors — the client retries these automatically (3 retries, exponential backoff) before raising
- Malformed/missing fields (e.g., a ticker with no trades yet) show up as `None` attributes on the model, not exceptions — always guard with `if snap.last_trade and snap.last_trade.price is not None` rather than assuming presence

## 7. Notes & Gotchas

- The snapshot-all endpoint returns **all requested tickers in one call** — essential for the free tier's 5 req/min budget with a 10+ ticker watchlist
- Timestamps across the API are **inconsistent in unit**: `updated`/`sip_timestamp` on snapshots and trades are Unix **nanoseconds**; `timestamp` on `Agg`/`PreviousCloseAgg` bars is Unix **milliseconds**. Always check which model you're reading before dividing.
- During closed-market hours, `last_trade.price` reflects the last traded price, which may include after-hours activity
- `day` resets when a new session starts; during pre-market it may still reflect the prior session until the first print comes in — `prev_day` is the reliable "yesterday's close" regardless of what point in the session you're in
- Snapshot data is cleared once daily (around market data reset, early morning ET) and repopulates as exchanges report

## Sources

- [Overview | Stocks REST API - Massive](https://massive.com/docs/rest/stocks/overview)
- [Full Market Snapshot | Stocks REST API - Massive](https://massive.com/docs/rest/stocks/snapshots/full-market-snapshot)
- [Single Ticker Snapshot | Stocks REST API - Massive](https://massive.com/docs/rest/stocks/snapshots/single-ticker-snapshot)
- [Unified Snapshot | Stocks REST API - Massive](https://massive.com/docs/rest/stocks/snapshots/unified-snapshot)
- [Previous Day Bar (OHLC) | Stocks REST API - Massive](https://massive.com/docs/rest/stocks/aggregates/previous-day-bar)
- [Custom Bars (OHLC) | Stocks REST API - Massive](https://massive.com/docs/rest/stocks/aggregates/custom-bars)
- [Stocks REST llms-full.txt - Massive](https://massive.com/docs/rest/stocks/llms-full.txt)
- [Polygon.io is Now Massive | Massive](https://massive.com/blog/polygon-is-now-massive)
- [What is the request limit for Massive's RESTful APIs? | Massive](https://massive.com/knowledge-base/article/what-is-the-request-limit-for-massives-restful-apis)
- [GitHub - massive-com/client-python](https://github.com/massive-com/client-python) — source verified directly: `massive/rest/__init__.py`, `massive/rest/snapshot.py`, `massive/rest/aggs.py`, `massive/rest/trades.py`, `massive/rest/quotes.py`, `massive/rest/models/snapshot.py`, `massive/rest/models/aggs.py`, `massive/rest/models/trades.py`, `massive/rest/models/quotes.py`, `massive/rest/base.py`, `massive/modelclass.py`
