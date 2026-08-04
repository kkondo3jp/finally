"""FastAPI application: lifespan wiring, routers, and static frontend serving."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from . import db, state
from .api import chat, health, portfolio, watchlist
from .market.factory import create_market_data_source
from .market.stream import create_stream_router
from .services import portfolio as portfolio_service

logger = logging.getLogger(__name__)

SNAPSHOT_INTERVAL_SECONDS = 30
STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


async def _tickers_to_track() -> list[str]:
    """Watchlist plus any held ticker, so open positions stay priceable and sellable."""
    tickers = await db.list_watchlist()
    held = [p.ticker for p in await db.list_positions() if p.quantity > 0]
    return tickers + [t for t in held if t not in tickers]


async def _snapshot_loop() -> None:
    """Record total portfolio value every 30 seconds for the P&L chart."""
    while True:
        await asyncio.sleep(SNAPSHOT_INTERVAL_SECONDS)
        try:
            await portfolio_service.record_value_snapshot()
        except Exception:
            logger.exception("Portfolio snapshot failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.initialize()

    price_cache = state.get_price_cache()
    source = create_market_data_source(price_cache)
    state.set_market_source(source)
    await source.start(await _tickers_to_track())

    snapshot_task = asyncio.create_task(_snapshot_loop(), name="portfolio-snapshots")
    logger.info("FinAlly backend ready")

    yield

    snapshot_task.cancel()
    try:
        await snapshot_task
    except asyncio.CancelledError:
        pass
    await source.stop()
    state.set_market_source(None)


def create_app() -> FastAPI:
    app = FastAPI(title="FinAlly", version="0.1.0", lifespan=lifespan)

    app.include_router(health.router)
    app.include_router(portfolio.router)
    app.include_router(watchlist.router)
    app.include_router(chat.router)
    app.include_router(create_stream_router(state.get_price_cache()))

    # Mounted last so it never shadows an /api route. The directory is empty until
    # the Docker build drops the Next.js export in.
    STATIC_DIR.mkdir(parents=True, exist_ok=True)
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")

    return app


app = create_app()
