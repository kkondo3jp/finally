"""Data models for the persistence layer."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

import aiosqlite

DEFAULT_USER_ID = "default"


@dataclass(frozen=True, slots=True)
class UserProfile:
    """User state — currently just the cash balance."""

    id: str
    cash_balance: float
    created_at: str

    @classmethod
    def from_row(cls, row: aiosqlite.Row) -> UserProfile:
        return cls(
            id=row["id"],
            cash_balance=row["cash_balance"],
            created_at=row["created_at"],
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "cash_balance": self.cash_balance,
            "created_at": self.created_at,
        }


@dataclass(frozen=True, slots=True)
class Position:
    """A holding in a single ticker. Quantity may be fractional."""

    id: str
    user_id: str
    ticker: str
    quantity: float
    avg_cost: float
    updated_at: str

    @classmethod
    def from_row(cls, row: aiosqlite.Row) -> Position:
        return cls(
            id=row["id"],
            user_id=row["user_id"],
            ticker=row["ticker"],
            quantity=row["quantity"],
            avg_cost=row["avg_cost"],
            updated_at=row["updated_at"],
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "ticker": self.ticker,
            "quantity": self.quantity,
            "avg_cost": self.avg_cost,
            "updated_at": self.updated_at,
        }


@dataclass(frozen=True, slots=True)
class Trade:
    """An executed trade. Append-only history."""

    id: str
    user_id: str
    ticker: str
    side: str  # "buy" or "sell"
    quantity: float
    price: float
    executed_at: str

    @classmethod
    def from_row(cls, row: aiosqlite.Row) -> Trade:
        return cls(
            id=row["id"],
            user_id=row["user_id"],
            ticker=row["ticker"],
            side=row["side"],
            quantity=row["quantity"],
            price=row["price"],
            executed_at=row["executed_at"],
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "ticker": self.ticker,
            "side": self.side,
            "quantity": self.quantity,
            "price": self.price,
            "executed_at": self.executed_at,
        }


@dataclass(frozen=True, slots=True)
class Snapshot:
    """Total portfolio value at a point in time."""

    id: str
    user_id: str
    total_value: float
    recorded_at: str

    @classmethod
    def from_row(cls, row: aiosqlite.Row) -> Snapshot:
        return cls(
            id=row["id"],
            user_id=row["user_id"],
            total_value=row["total_value"],
            recorded_at=row["recorded_at"],
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "total_value": self.total_value,
            "recorded_at": self.recorded_at,
        }


@dataclass(frozen=True, slots=True)
class ChatMessage:
    """One turn of the conversation with the LLM assistant."""

    id: str
    user_id: str
    role: str  # "user" or "assistant"
    content: str
    actions: dict[str, Any] | list[Any] | None
    created_at: str

    @classmethod
    def from_row(cls, row: aiosqlite.Row) -> ChatMessage:
        raw = row["actions"]
        return cls(
            id=row["id"],
            user_id=row["user_id"],
            role=row["role"],
            content=row["content"],
            actions=json.loads(raw) if raw else None,
            created_at=row["created_at"],
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "role": self.role,
            "content": self.content,
            "actions": self.actions,
            "created_at": self.created_at,
        }


@dataclass(frozen=True, slots=True)
class WatchlistEntry:
    """A ticker on a user's watchlist."""

    id: str
    user_id: str
    ticker: str
    added_at: str

    @classmethod
    def from_row(cls, row: aiosqlite.Row) -> WatchlistEntry:
        return cls(
            id=row["id"],
            user_id=row["user_id"],
            ticker=row["ticker"],
            added_at=row["added_at"],
        )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "ticker": self.ticker,
            "added_at": self.added_at,
        }
