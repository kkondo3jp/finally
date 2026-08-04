"""Portfolio valuation — positions marked to market against the shared PriceCache."""

from __future__ import annotations

from app import db
from app.db.models import DEFAULT_USER_ID, Position
from app.state import get_price_cache


def _current_price(position: Position) -> float:
    """Latest cached price, falling back to cost basis for untracked tickers."""
    return get_price_cache().get_price(position.ticker) or position.avg_cost


def value_position(position: Position) -> dict:
    price = _current_price(position)
    cost_basis = position.quantity * position.avg_cost
    market_value = position.quantity * price
    unrealized_pnl = market_value - cost_basis
    return {
        "ticker": position.ticker,
        "quantity": position.quantity,
        "avg_cost": round(position.avg_cost, 4),
        "current_price": round(price, 2),
        "cost_basis": round(cost_basis, 2),
        "market_value": round(market_value, 2),
        "unrealized_pnl": round(unrealized_pnl, 2),
        "unrealized_pnl_percent": round(unrealized_pnl / cost_basis * 100, 2) if cost_basis else 0.0,
        "updated_at": position.updated_at,
    }


async def get_portfolio(user_id: str = DEFAULT_USER_ID) -> dict:
    """Full portfolio snapshot: cash, marked-to-market positions, and totals."""
    cash_balance = await db.get_cash_balance(user_id)
    positions = [value_position(p) for p in await db.list_positions(user_id)]

    positions_value = sum((p["market_value"] for p in positions), 0.0)
    cost_basis = sum((p["cost_basis"] for p in positions), 0.0)
    unrealized_pnl = positions_value - cost_basis

    return {
        "cash_balance": round(cash_balance, 2),
        "positions": positions,
        "positions_value": round(positions_value, 2),
        "total_value": round(cash_balance + positions_value, 2),
        "cost_basis": round(cost_basis, 2),
        "unrealized_pnl": round(unrealized_pnl, 2),
        "unrealized_pnl_percent": round(unrealized_pnl / cost_basis * 100, 2) if cost_basis else 0.0,
    }


async def get_total_value(user_id: str = DEFAULT_USER_ID) -> float:
    """Cash plus the market value of every position."""
    cash_balance = await db.get_cash_balance(user_id)
    positions = await db.list_positions(user_id)
    positions_value = sum((p.quantity * _current_price(p) for p in positions), 0.0)
    return round(cash_balance + positions_value, 2)


async def record_value_snapshot(user_id: str = DEFAULT_USER_ID) -> float:
    """Persist the current total value to portfolio_snapshots. Returns that value."""
    total_value = await get_total_value(user_id)
    await db.record_snapshot(total_value, user_id)
    return total_value
