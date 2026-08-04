"""Health check endpoint."""

from __future__ import annotations

from fastapi import APIRouter

from app.state import get_market_source, get_price_cache

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
async def health() -> dict:
    source = get_market_source()
    return {
        "status": "ok",
        "market_data_connected": source is not None,
        "tickers_tracked": len(get_price_cache()),
    }
