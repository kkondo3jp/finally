"""Async data-access functions. All backend SQL lives here."""

from __future__ import annotations

import json
import uuid
from typing import Any

from .connection import connect
from .models import (
    DEFAULT_USER_ID,
    ChatMessage,
    Position,
    Snapshot,
    Trade,
    UserProfile,
    WatchlistEntry,
)
from .utils import utc_now_iso


def _normalize(ticker: str) -> str:
    return ticker.strip().upper()


# --- User profile / cash -------------------------------------------------


async def get_user_profile(user_id: str = DEFAULT_USER_ID) -> UserProfile | None:
    async with connect() as conn:
        async with conn.execute("SELECT * FROM users_profile WHERE id = ?", (user_id,)) as cursor:
            row = await cursor.fetchone()
    return UserProfile.from_row(row) if row else None


async def get_cash_balance(user_id: str = DEFAULT_USER_ID) -> float:
    async with connect() as conn:
        async with conn.execute(
            "SELECT cash_balance FROM users_profile WHERE id = ?", (user_id,)
        ) as cursor:
            row = await cursor.fetchone()
    if row is None:
        raise ValueError(f"No user profile for user_id={user_id!r}")
    return row["cash_balance"]


async def set_cash_balance(amount: float, user_id: str = DEFAULT_USER_ID) -> float:
    """Set the cash balance, creating the profile if it doesn't exist. Returns the new balance."""
    async with connect() as conn:
        await conn.execute(
            """
            INSERT INTO users_profile (id, cash_balance, created_at) VALUES (?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET cash_balance = excluded.cash_balance
            """,
            (user_id, amount, utc_now_iso()),
        )
        await conn.commit()
    return amount


# --- Watchlist -----------------------------------------------------------


async def list_watchlist(user_id: str = DEFAULT_USER_ID) -> list[str]:
    """Watchlist tickers in the order they were added."""
    async with connect() as conn:
        async with conn.execute(
            "SELECT ticker FROM watchlist WHERE user_id = ? ORDER BY added_at, rowid",
            (user_id,),
        ) as cursor:
            rows = await cursor.fetchall()
    return [row["ticker"] for row in rows]


async def list_watchlist_entries(user_id: str = DEFAULT_USER_ID) -> list[WatchlistEntry]:
    async with connect() as conn:
        async with conn.execute(
            "SELECT * FROM watchlist WHERE user_id = ? ORDER BY added_at, rowid",
            (user_id,),
        ) as cursor:
            rows = await cursor.fetchall()
    return [WatchlistEntry.from_row(row) for row in rows]


async def add_watchlist_ticker(ticker: str, user_id: str = DEFAULT_USER_ID) -> bool:
    """Add a ticker. Returns True if inserted, False if it was already present."""
    async with connect() as conn:
        cursor = await conn.execute(
            "INSERT OR IGNORE INTO watchlist (id, user_id, ticker, added_at) VALUES (?, ?, ?, ?)",
            (str(uuid.uuid4()), user_id, _normalize(ticker), utc_now_iso()),
        )
        await conn.commit()
        return cursor.rowcount > 0


async def remove_watchlist_ticker(ticker: str, user_id: str = DEFAULT_USER_ID) -> bool:
    """Remove a ticker. Returns True if a row was deleted."""
    async with connect() as conn:
        cursor = await conn.execute(
            "DELETE FROM watchlist WHERE user_id = ? AND ticker = ?",
            (user_id, _normalize(ticker)),
        )
        await conn.commit()
        return cursor.rowcount > 0


# --- Positions -----------------------------------------------------------


async def list_positions(user_id: str = DEFAULT_USER_ID) -> list[Position]:
    async with connect() as conn:
        async with conn.execute(
            "SELECT * FROM positions WHERE user_id = ? ORDER BY ticker", (user_id,)
        ) as cursor:
            rows = await cursor.fetchall()
    return [Position.from_row(row) for row in rows]


async def get_position(ticker: str, user_id: str = DEFAULT_USER_ID) -> Position | None:
    async with connect() as conn:
        async with conn.execute(
            "SELECT * FROM positions WHERE user_id = ? AND ticker = ?",
            (user_id, _normalize(ticker)),
        ) as cursor:
            row = await cursor.fetchone()
    return Position.from_row(row) if row else None


async def upsert_position(
    ticker: str,
    quantity: float,
    avg_cost: float,
    user_id: str = DEFAULT_USER_ID,
) -> Position | None:
    """Insert or replace a position's quantity and avg_cost.

    A quantity of zero (or less) deletes the row instead, so a fully closed position
    disappears from the portfolio. Returns the stored position, or None if deleted.
    """
    normalized = _normalize(ticker)
    if quantity <= 0:
        await delete_position(normalized, user_id)
        return None

    async with connect() as conn:
        await conn.execute(
            """
            INSERT INTO positions (id, user_id, ticker, quantity, avg_cost, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (user_id, ticker) DO UPDATE SET
                quantity = excluded.quantity,
                avg_cost = excluded.avg_cost,
                updated_at = excluded.updated_at
            """,
            (str(uuid.uuid4()), user_id, normalized, quantity, avg_cost, utc_now_iso()),
        )
        await conn.commit()
        async with conn.execute(
            "SELECT * FROM positions WHERE user_id = ? AND ticker = ?",
            (user_id, normalized),
        ) as cursor:
            row = await cursor.fetchone()
    return Position.from_row(row)


async def delete_position(ticker: str, user_id: str = DEFAULT_USER_ID) -> bool:
    """Remove a position entirely. Returns True if a row was deleted."""
    async with connect() as conn:
        cursor = await conn.execute(
            "DELETE FROM positions WHERE user_id = ? AND ticker = ?",
            (user_id, _normalize(ticker)),
        )
        await conn.commit()
        return cursor.rowcount > 0


# --- Trades --------------------------------------------------------------


async def record_trade(
    ticker: str,
    side: str,
    quantity: float,
    price: float,
    user_id: str = DEFAULT_USER_ID,
) -> Trade:
    """Append a trade to the history. `side` must be 'buy' or 'sell'."""
    normalized_side = side.strip().lower()
    if normalized_side not in ("buy", "sell"):
        raise ValueError(f"side must be 'buy' or 'sell', got {side!r}")

    trade = Trade(
        id=str(uuid.uuid4()),
        user_id=user_id,
        ticker=_normalize(ticker),
        side=normalized_side,
        quantity=quantity,
        price=price,
        executed_at=utc_now_iso(),
    )
    async with connect() as conn:
        await conn.execute(
            """
            INSERT INTO trades (id, user_id, ticker, side, quantity, price, executed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                trade.id,
                trade.user_id,
                trade.ticker,
                trade.side,
                trade.quantity,
                trade.price,
                trade.executed_at,
            ),
        )
        await conn.commit()
    return trade


async def list_trades(user_id: str = DEFAULT_USER_ID, limit: int | None = None) -> list[Trade]:
    """Trade history, oldest first. With `limit`, returns the most recent N (still oldest first)."""
    async with connect() as conn:
        if limit is None:
            query = "SELECT * FROM trades WHERE user_id = ? ORDER BY executed_at, rowid"
            params: tuple[Any, ...] = (user_id,)
        else:
            query = (
                "SELECT * FROM ("
                "SELECT * FROM trades WHERE user_id = ? ORDER BY executed_at DESC, rowid DESC "
                "LIMIT ?) ORDER BY executed_at, rowid"
            )
            params = (user_id, limit)
        async with conn.execute(query, params) as cursor:
            rows = await cursor.fetchall()
    return [Trade.from_row(row) for row in rows]


# --- Portfolio snapshots -------------------------------------------------


async def record_snapshot(total_value: float, user_id: str = DEFAULT_USER_ID) -> Snapshot:
    snapshot = Snapshot(
        id=str(uuid.uuid4()),
        user_id=user_id,
        total_value=total_value,
        recorded_at=utc_now_iso(),
    )
    async with connect() as conn:
        await conn.execute(
            """
            INSERT INTO portfolio_snapshots (id, user_id, total_value, recorded_at)
            VALUES (?, ?, ?, ?)
            """,
            (snapshot.id, snapshot.user_id, snapshot.total_value, snapshot.recorded_at),
        )
        await conn.commit()
    return snapshot


async def list_snapshots(
    user_id: str = DEFAULT_USER_ID, limit: int | None = None
) -> list[Snapshot]:
    """Snapshots oldest first. With `limit`, returns the most recent N (still oldest first)."""
    async with connect() as conn:
        if limit is None:
            query = (
                "SELECT * FROM portfolio_snapshots WHERE user_id = ? ORDER BY recorded_at, rowid"
            )
            params: tuple[Any, ...] = (user_id,)
        else:
            query = (
                "SELECT * FROM ("
                "SELECT * FROM portfolio_snapshots WHERE user_id = ? "
                "ORDER BY recorded_at DESC, rowid DESC LIMIT ?) ORDER BY recorded_at, rowid"
            )
            params = (user_id, limit)
        async with conn.execute(query, params) as cursor:
            rows = await cursor.fetchall()
    return [Snapshot.from_row(row) for row in rows]


# --- Chat ----------------------------------------------------------------


async def add_chat_message(
    role: str,
    content: str,
    actions: dict[str, Any] | list[Any] | None = None,
    user_id: str = DEFAULT_USER_ID,
) -> ChatMessage:
    """Append a chat message. `role` must be 'user' or 'assistant'.

    `actions` is stored as JSON — use it for trades/watchlist changes the assistant executed.
    """
    normalized_role = role.strip().lower()
    if normalized_role not in ("user", "assistant"):
        raise ValueError(f"role must be 'user' or 'assistant', got {role!r}")

    message = ChatMessage(
        id=str(uuid.uuid4()),
        user_id=user_id,
        role=normalized_role,
        content=content,
        actions=actions,
        created_at=utc_now_iso(),
    )
    async with connect() as conn:
        await conn.execute(
            """
            INSERT INTO chat_messages (id, user_id, role, content, actions, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                message.id,
                message.user_id,
                message.role,
                message.content,
                json.dumps(actions) if actions is not None else None,
                message.created_at,
            ),
        )
        await conn.commit()
    return message


async def list_chat_messages(
    user_id: str = DEFAULT_USER_ID, limit: int | None = None
) -> list[ChatMessage]:
    """Conversation history oldest first. With `limit`, the most recent N (still oldest first)."""
    async with connect() as conn:
        if limit is None:
            query = "SELECT * FROM chat_messages WHERE user_id = ? ORDER BY created_at, rowid"
            params: tuple[Any, ...] = (user_id,)
        else:
            query = (
                "SELECT * FROM ("
                "SELECT * FROM chat_messages WHERE user_id = ? "
                "ORDER BY created_at DESC, rowid DESC LIMIT ?) ORDER BY created_at, rowid"
            )
            params = (user_id, limit)
        async with conn.execute(query, params) as cursor:
            rows = await cursor.fetchall()
    return [ChatMessage.from_row(row) for row in rows]
