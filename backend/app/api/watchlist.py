"""Watchlist endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services import watchlist as watchlist_service

router = APIRouter(prefix="/api/watchlist", tags=["watchlist"])


class WatchlistRequest(BaseModel):
    ticker: str


@router.get("")
async def get_watchlist() -> dict:
    return {"watchlist": await watchlist_service.get_watchlist()}


@router.post("")
async def add_ticker(request: WatchlistRequest) -> dict:
    try:
        added = await watchlist_service.add_to_watchlist(request.ticker)
    except watchlist_service.InvalidTickerError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "ticker": request.ticker.strip().upper(),
        "added": added,
        "watchlist": await watchlist_service.get_watchlist(),
    }


@router.delete("/{ticker}")
async def remove_ticker(ticker: str) -> dict:
    try:
        removed = await watchlist_service.remove_from_watchlist(ticker)
    except watchlist_service.InvalidTickerError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not removed:
        raise HTTPException(status_code=404, detail=f"{ticker.strip().upper()} is not watched")
    return {
        "ticker": ticker.strip().upper(),
        "removed": True,
        "watchlist": await watchlist_service.get_watchlist(),
    }
