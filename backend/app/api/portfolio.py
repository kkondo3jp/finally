"""Portfolio endpoints: holdings, trade execution, and value history."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app import db
from app.services import portfolio as portfolio_service
from app.services import trading

router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])


class TradeRequest(BaseModel):
    """Field validation lives in the service so every rejection is a 400 with one message."""

    ticker: str
    quantity: float
    side: str


@router.get("")
async def get_portfolio() -> dict:
    return await portfolio_service.get_portfolio()


@router.post("/trade")
async def execute_trade(request: TradeRequest) -> dict:
    try:
        result = await trading.execute_trade(
            ticker=request.ticker,
            side=request.side,
            quantity=request.quantity,
        )
    except trading.TradeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return result.to_dict()


@router.get("/history")
async def get_history(limit: int | None = None) -> dict:
    snapshots = await db.list_snapshots(limit=limit)
    return {
        "snapshots": [
            {"total_value": s.total_value, "recorded_at": s.recorded_at} for s in snapshots
        ]
    }
