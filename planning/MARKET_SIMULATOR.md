# Market Simulator Design

Approach and code structure for simulating realistic, correlated stock prices when no `MASSIVE_API_KEY` is configured. This is the default mode — most users will run FinAlly on the simulator.

This document reflects the actual implementation in `backend/app/market/simulator.py` and `seed_prices.py`, tested by 27 tests across `test_simulator.py` and `test_simulator_source.py` (98% coverage on `simulator.py`, per `planning/MARKET_DATA_SUMMARY.md`).

## 1. Overview

The simulator uses **Geometric Brownian Motion (GBM)** — the same stochastic process underlying Black-Scholes option pricing. Prices evolve continuously with random noise, are guaranteed positive (the update is multiplicative via `exp()`), and produce the lognormal return distribution seen in real markets. Updates run at ~500ms intervals via `SimulatorDataSource`, producing a continuous stream that feels alive rather than mechanically stepped.

## 2. GBM Math

At each time step:

```
S(t+dt) = S(t) * exp((mu - sigma^2/2) * dt + sigma * sqrt(dt) * Z)
```

- `S(t)` — current price
- `mu` — annualized drift (expected return), e.g. `0.05` (5%)
- `sigma` — annualized volatility, e.g. `0.22` (22%)
- `dt` — time step as a fraction of a trading year
- `Z` — standard normal random draw, correlated across tickers (see §3)

`dt` is derived from real trading-calendar assumptions rather than picked arbitrarily:

```python
TRADING_SECONDS_PER_YEAR = 252 * 6.5 * 3600   # 252 trading days * 6.5h/day * 3600s/h = 5,896,800
DEFAULT_DT = 0.5 / TRADING_SECONDS_PER_YEAR    # 0.5s tick / trading-year seconds ≈ 8.48e-8
```

This tiny `dt` produces small, sub-cent-scale moves per 500ms tick that accumulate into realistic intraday ranges over minutes of runtime — a stock with `sigma=0.22` doesn't jump 2% in one tick, it drifts there over hundreds of ticks, the way a real feed would.

## 3. Correlated Moves

Real stocks don't move independently — tech names tend to move together on macro news, etc. The simulator generates correlated random draws via **Cholesky decomposition** of a correlation matrix: given correlation matrix `C`, compute `L = cholesky(C)`, then for independent standard normals `Z_independent`, `Z_correlated = L @ Z_independent` has exactly the target covariance structure.

```python
CORRELATION_GROUPS = {
    "tech": {"AAPL", "GOOGL", "MSFT", "AMZN", "META", "NVDA", "NFLX"},
    "finance": {"JPM", "V"},
}
INTRA_TECH_CORR = 0.6       # tech stocks move together
INTRA_FINANCE_CORR = 0.5    # finance stocks move together
CROSS_GROUP_CORR = 0.3      # between sectors, or either ticker unrecognized
TSLA_CORR = 0.3             # TSLA is checked first and always gets this, even though it's in the tech set — it does its own thing
```

Pairwise correlation lookup (`_pairwise_correlation`) checks TSLA involvement first (so TSLA never inherits the 0.6 intra-tech correlation despite the ticker being economically "tech"), then same-tech, then same-finance, defaulting to the 0.3 cross-group baseline otherwise — including for any ticker added dynamically that isn't in either named group.

The correlation matrix must be positive semi-definite for Cholesky to succeed; the two fixed correlation values (0.6, 0.5) plus the uniform 0.3 baseline are chosen conservatively enough that this always holds for the group structure above.

## 4. Random Events

Every step, each ticker independently has a small probability of a sudden 2-5% move — visual drama that a pure diffusion process doesn't produce on its own (real markets have jumps, not just drift):

```python
event_probability = 0.001   # ~0.1% per tick per ticker

if random.random() < event_probability:
    shock_magnitude = random.uniform(0.02, 0.05)
    shock_sign = random.choice([-1, 1])
    price *= 1 + shock_magnitude * shock_sign
```

At 2 ticks/sec, 0.1% per tick means roughly one event every 500 seconds *per ticker*. With the default 10-ticker watchlist, that's roughly one noticeable jump somewhere on the board every ~50 seconds — frequent enough to keep a live dashboard interesting without every move looking like an event.

## 5. Seed Prices & Per-Ticker Parameters

```python
SEED_PRICES: dict[str, float] = {
    "AAPL": 190.00, "GOOGL": 175.00, "MSFT": 420.00, "AMZN": 185.00, "TSLA": 250.00,
    "NVDA": 800.00, "META": 500.00, "JPM": 195.00, "V": 280.00, "NFLX": 600.00,
}
```

| Ticker | sigma (volatility) | mu (drift) | Character |
|---|---|---|---|
| AAPL | 0.22 | 0.05 | |
| GOOGL | 0.25 | 0.05 | |
| MSFT | 0.20 | 0.05 | |
| AMZN | 0.28 | 0.05 | |
| TSLA | 0.50 | 0.03 | high volatility |
| NVDA | 0.40 | 0.08 | high volatility, strong drift |
| META | 0.30 | 0.05 | |
| JPM | 0.18 | 0.04 | low volatility (bank) |
| V | 0.17 | 0.04 | low volatility (payments) |
| NFLX | 0.35 | 0.05 | |

```python
DEFAULT_PARAMS: dict[str, float] = {"sigma": 0.25, "mu": 0.05}   # for dynamically added, unrecognized tickers
```

A ticker added at runtime that isn't in `SEED_PRICES` starts at `random.uniform(50.0, 300.0)` and uses `DEFAULT_PARAMS` for its GBM behavior.

## 6. Implementation

### 6.1 `GBMSimulator`

Pure simulation core — no asyncio, no cache access, just price state and math. Kept this way deliberately so it's trivially unit-testable in isolation (`test_simulator.py`).

```python
class GBMSimulator:
    TRADING_SECONDS_PER_YEAR = 252 * 6.5 * 3600
    DEFAULT_DT = 0.5 / TRADING_SECONDS_PER_YEAR

    def __init__(self, tickers: list[str], dt: float = DEFAULT_DT, event_probability: float = 0.001) -> None:
        self._dt = dt
        self._event_prob = event_probability
        self._tickers: list[str] = []
        self._prices: dict[str, float] = {}
        self._params: dict[str, dict[str, float]] = {}
        self._cholesky: np.ndarray | None = None
        for ticker in tickers:
            self._add_ticker_internal(ticker)   # batch add without rebuilding Cholesky each time
        self._rebuild_cholesky()                 # ... then build it once for the full initial set

    def step(self) -> dict[str, float]:
        """Advance all tickers by one time step. Hot path — called every 500ms."""
        n = len(self._tickers)
        if n == 0:
            return {}

        z_independent = np.random.standard_normal(n)
        z = self._cholesky @ z_independent if self._cholesky is not None else z_independent

        result = {}
        for i, ticker in enumerate(self._tickers):
            mu, sigma = self._params[ticker]["mu"], self._params[ticker]["sigma"]
            drift = (mu - 0.5 * sigma**2) * self._dt
            diffusion = sigma * math.sqrt(self._dt) * z[i]
            self._prices[ticker] *= math.exp(drift + diffusion)

            if random.random() < self._event_prob:
                shock = random.uniform(0.02, 0.05) * random.choice([-1, 1])
                self._prices[ticker] *= 1 + shock

            result[ticker] = round(self._prices[ticker], 2)
        return result

    def add_ticker(self, ticker: str) -> None:
        """Rebuilds the correlation matrix — O(n^2), but n stays small (<50 tickers in practice)."""
        if ticker in self._prices:
            return
        self._add_ticker_internal(ticker)
        self._rebuild_cholesky()

    def remove_ticker(self, ticker: str) -> None: ...   # same rebuild-on-change pattern
    def get_price(self, ticker: str) -> float | None: ...
    def get_tickers(self) -> list[str]: ...

    def _rebuild_cholesky(self) -> None:
        n = len(self._tickers)
        if n <= 1:
            self._cholesky = None    # nothing to correlate with fewer than 2 tickers
            return
        corr = np.eye(n)
        for i in range(n):
            for j in range(i + 1, n):
                rho = self._pairwise_correlation(self._tickers[i], self._tickers[j])
                corr[i, j] = corr[j, i] = rho
        self._cholesky = np.linalg.cholesky(corr)
```

Two initialization-order details worth preserving if this code is ever touched: `add_ticker()`/`remove_ticker()` each rebuild the Cholesky matrix immediately (correct but O(n²) per call), while `__init__` batches all initial tickers through `_add_ticker_internal()` first and rebuilds **once** at the end — avoiding n rebuilds for n initial tickers at startup.

### 6.2 `SimulatorDataSource`

The `MarketDataSource` implementation (see `planning/MARKET_INTERFACE.md`) that wraps `GBMSimulator` in an asyncio loop and connects it to the shared `PriceCache`.

```python
class SimulatorDataSource(MarketDataSource):
    def __init__(self, price_cache: PriceCache, update_interval: float = 0.5,
                 event_probability: float = 0.001) -> None:
        self._cache = price_cache
        self._interval = update_interval
        self._sim: GBMSimulator | None = None
        self._task: asyncio.Task | None = None

    async def start(self, tickers: list[str]) -> None:
        self._sim = GBMSimulator(tickers=tickers, event_probability=self._event_prob)
        for ticker in tickers:                              # seed the cache before the loop even starts
            price = self._sim.get_price(ticker)
            if price is not None:
                self._cache.update(ticker=ticker, price=price)
        self._task = asyncio.create_task(self._run_loop(), name="simulator-loop")

    async def _run_loop(self) -> None:
        while True:
            try:
                for ticker, price in self._sim.step().items():
                    self._cache.update(ticker=ticker, price=price)
            except Exception:
                logger.exception("Simulator step failed")   # log and keep going, never let the feed die
            await asyncio.sleep(self._interval)

    async def add_ticker(self, ticker: str) -> None:
        self._sim.add_ticker(ticker)
        price = self._sim.get_price(ticker)
        if price is not None:
            self._cache.update(ticker=ticker, price=price)  # seed immediately, don't wait for the next tick
```

## 7. File Structure

```
backend/
  app/
    market/
      simulator.py       # GBMSimulator + SimulatorDataSource
      seed_prices.py       # SEED_PRICES, TICKER_PARAMS, DEFAULT_PARAMS, CORRELATION_GROUPS, correlation constants
```

`seed_prices.py` is pure data — dictionaries and constants only, no logic — kept separate from `simulator.py` so tuning the market's "personality" (adding a ticker, adjusting a volatility) never requires touching simulation code.

## 8. Behavior Notes

- Prices can never go negative — GBM's multiplicative `exp()` update guarantees positivity regardless of how extreme the random draw is
- The tiny `dt` produces sub-cent moves per tick, which is intentional: real intraday moves accumulate from many small ticks, not from one 500ms step doing all the work
- `sigma=0.50` (TSLA) over a simulated trading day produces roughly the intraday range you'd expect from the real ticker's historical volatility
- Random events land roughly once every 50 seconds across a 10-ticker watchlist — enough to keep a live dashboard interesting without every move reading as manufactured drama
- Cholesky rebuild on add/remove is `O(n²)` — irrelevant at the scale FinAlly operates at (single-user watchlist, well under 50 tickers)
- `GBMSimulator` has no knowledge of `asyncio`, `PriceCache`, or timing — it's a synchronous, side-effect-free `step()` function, which is what makes it cheap to unit test exhaustively (17 tests in `test_simulator.py`) separately from the async wiring (10 tests in `test_simulator_source.py`)
