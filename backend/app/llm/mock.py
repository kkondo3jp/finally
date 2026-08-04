"""Deterministic offline responses used when LLM_MOCK=true. Never touches the network.

The keyword scheme (case-insensitive, all matches in a message are collected):

    "buy <qty> <TICKER>"    -> a buy TradeInstruction      e.g. "buy 5 AAPL"
    "sell <qty> <TICKER>"   -> a sell TradeInstruction     e.g. "sell 2.5 TSLA"
    "watch <TICKER>"        -> a watchlist add             e.g. "watch PYPL"
    "unwatch <TICKER>"      -> a watchlist remove          e.g. "unwatch NFLX"

Anything else produces a plain informational reply summarizing the portfolio.
"""

from __future__ import annotations

import os
import re

from .schemas import ChatResponse, TradeInstruction, WatchlistChange

MOCK_ENV_VAR = "LLM_MOCK"

_TRADE_PATTERN = re.compile(r"\b(buy|sell)\s+(\d+(?:\.\d+)?)\s+([a-z]{1,5})\b", re.IGNORECASE)
_WATCHLIST_PATTERN = re.compile(r"\b(unwatch|watch)\s+([a-z]{1,5})\b", re.IGNORECASE)

_ACTION_BY_VERB = {"watch": "add", "unwatch": "remove"}


def is_mock_mode() -> bool:
    return os.environ.get(MOCK_ENV_VAR, "").strip().lower() in ("1", "true", "yes", "on")


def _summarize_portfolio(portfolio: dict | None) -> str:
    if portfolio is None:
        return "No portfolio data available."
    return (
        f"Cash ${portfolio['cash_balance']:,.2f} across {len(portfolio['positions'])} "
        f"position(s), total value ${portfolio['total_value']:,.2f}."
    )


def generate_response(user_message: str, portfolio: dict | None = None) -> ChatResponse:
    """Map a user message to a fixed response — same input always yields the same output."""
    trades = [
        TradeInstruction(ticker=ticker.upper(), side=verb.lower(), quantity=float(quantity))
        for verb, quantity, ticker in _TRADE_PATTERN.findall(user_message)
    ]
    watchlist_changes = [
        WatchlistChange(ticker=ticker.upper(), action=_ACTION_BY_VERB[verb.lower()])
        for verb, ticker in _WATCHLIST_PATTERN.findall(user_message)
    ]

    parts = []
    if trades:
        parts.append(
            "Executing "
            + ", ".join(f"{t.side.upper()} {t.quantity:g} {t.ticker}" for t in trades)
            + "."
        )
    if watchlist_changes:
        parts.append(
            "Watchlist: " + ", ".join(f"{c.action} {c.ticker}" for c in watchlist_changes) + "."
        )
    if not parts:
        parts.append(_summarize_portfolio(portfolio))

    return ChatResponse(
        message="[mock] " + " ".join(parts),
        trades=trades,
        watchlist_changes=watchlist_changes,
    )
