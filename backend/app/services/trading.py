"""Trade execution — validation, position math, and persistence."""

from __future__ import annotations

from dataclasses import dataclass

from app import db
from app.db.models import DEFAULT_USER_ID
from app.state import get_price_cache

from . import portfolio as portfolio_service

# Absorbs float noise so 100 shares bought is still exactly 100 shares sellable.
EPSILON = 1e-9


class TradeError(Exception):
    """Base class for trades rejected by validation. Message is user-facing."""


class InvalidTradeError(TradeError):
    """Malformed request: non-positive quantity, unknown side, blank ticker."""


class UnknownTickerError(TradeError):
    """No live price available for the ticker."""


class InsufficientFundsError(TradeError):
    """Buy costs more than the available cash balance."""


class InsufficientSharesError(TradeError):
    """Sell exceeds the shares currently held."""


@dataclass(frozen=True, slots=True)
class TradeResult:
    """Everything a caller needs to describe a filled trade."""

    trade_id: str
    ticker: str
    side: str
    quantity: float
    price: float
    total: float
    cash_balance: float
    position: dict | None
    total_value: float
    executed_at: str

    def to_dict(self) -> dict:
        return {
            "trade_id": self.trade_id,
            "ticker": self.ticker,
            "side": self.side,
            "quantity": self.quantity,
            "price": self.price,
            "total": self.total,
            "cash_balance": self.cash_balance,
            "position": self.position,
            "total_value": self.total_value,
            "executed_at": self.executed_at,
        }

    def summary(self) -> str:
        return (
            f"{self.side.upper()} {self.quantity:g} {self.ticker} @ ${self.price:.2f} "
            f"= ${self.total:,.2f}"
        )


async def execute_trade(
    ticker: str,
    side: str,
    quantity: float,
    user_id: str = DEFAULT_USER_ID,
) -> TradeResult:
    """Execute a market order at the current cached price.

    Raises a TradeError subclass if the order fails validation; nothing is
    written to the database in that case.
    """
    ticker = ticker.strip().upper()
    side = side.strip().lower()

    if not ticker:
        raise InvalidTradeError("Ticker is required")
    if side not in ("buy", "sell"):
        raise InvalidTradeError(f"Side must be 'buy' or 'sell', got {side!r}")
    if quantity <= 0:
        raise InvalidTradeError("Quantity must be greater than zero")

    price = get_price_cache().get_price(ticker)
    if price is None:
        raise UnknownTickerError(
            f"No live price for {ticker}. Add it to the watchlist before trading it."
        )

    total = round(quantity * price, 2)
    cash_balance = await db.get_cash_balance(user_id)
    position = await db.get_position(ticker, user_id)

    if side == "buy":
        if total > cash_balance + EPSILON:
            raise InsufficientFundsError(
                f"Insufficient funds: {ticker} x{quantity:g} costs ${total:,.2f} "
                f"but only ${cash_balance:,.2f} is available"
            )
        held = position.quantity if position else 0.0
        new_quantity = held + quantity
        prior_cost = held * position.avg_cost if position else 0.0
        new_avg_cost = (prior_cost + quantity * price) / new_quantity
        new_cash = round(cash_balance - total, 2)
    else:
        held = position.quantity if position else 0.0
        if quantity > held + EPSILON:
            raise InsufficientSharesError(
                f"Insufficient shares: cannot sell {quantity:g} {ticker}, "
                f"you hold {held:g}"
            )
        new_quantity = held - quantity
        if new_quantity < EPSILON:
            new_quantity = 0.0
        new_avg_cost = position.avg_cost if position else price
        new_cash = round(cash_balance + total, 2)

    # Cash first: a crash mid-sequence must never leave shares that weren't paid for.
    await db.set_cash_balance(new_cash, user_id)
    updated = await db.upsert_position(ticker, new_quantity, new_avg_cost, user_id)
    trade = await db.record_trade(ticker, side, quantity, price, user_id)
    total_value = await portfolio_service.record_value_snapshot(user_id)

    return TradeResult(
        trade_id=trade.id,
        ticker=ticker,
        side=side,
        quantity=quantity,
        price=price,
        total=total,
        cash_balance=new_cash,
        position=portfolio_service.value_position(updated) if updated else None,
        total_value=total_value,
        executed_at=trade.executed_at,
    )
