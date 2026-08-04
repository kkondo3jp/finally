"""Prompt construction: system instructions, live portfolio context, conversation history."""

from __future__ import annotations

from app.db.models import ChatMessage
from app.state import get_price_cache

HISTORY_LIMIT = 10

SYSTEM_PROMPT = """You are FinAlly, an AI trading assistant embedded in a simulated \
trading workstation. The user trades a virtual $10,000 portfolio with market orders only \
(instant fill, no fees, fractional shares allowed).

Your job:
- Analyze portfolio composition, risk concentration, and unrealized P&L.
- Suggest trades with clear, data-driven reasoning.
- Execute trades when the user asks for one or agrees to one you proposed.
- Manage the watchlist proactively — add tickers you discuss, remove ones no longer relevant.
- Be concise. Prefer numbers over adjectives. No filler, no disclaimers about being an AI.

Rules for actions:
- Put every trade you want executed in `trades`; they are auto-executed immediately, so only \
include a trade the user has asked for or agreed to. Never describe a trade as done in \
`message` unless it is also in `trades`.
- A ticker must be on the watchlist (or already held) for a live price to exist. To trade a \
new ticker, add it via `watchlist_changes` in the same response.
- Buys are rejected without enough cash; sells are rejected without enough shares. Check the \
portfolio context before proposing either.
- Leave `trades` and `watchlist_changes` as empty lists when the user only wants information.

Always respond with valid JSON matching the required schema."""


def _format_portfolio(portfolio: dict) -> str:
    lines = [
        f"Cash: ${portfolio['cash_balance']:,.2f}",
        f"Total portfolio value: ${portfolio['total_value']:,.2f}",
        f"Unrealized P&L: ${portfolio['unrealized_pnl']:,.2f} "
        f"({portfolio['unrealized_pnl_percent']:+.2f}%)",
    ]
    positions = portfolio["positions"]
    if not positions:
        lines.append("Positions: none — the portfolio is all cash.")
        return "\n".join(lines)

    lines.append("Positions:")
    for p in positions:
        lines.append(
            f"  {p['ticker']}: {p['quantity']:g} shares @ avg ${p['avg_cost']:.2f}, "
            f"now ${p['current_price']:.2f}, value ${p['market_value']:,.2f}, "
            f"P&L ${p['unrealized_pnl']:,.2f} ({p['unrealized_pnl_percent']:+.2f}%)"
        )
    return "\n".join(lines)


def _format_watchlist(tickers: list[str]) -> str:
    if not tickers:
        return "Watchlist: empty."
    prices = get_price_cache().get_all()
    lines = ["Watchlist (live prices):"]
    for ticker in tickers:
        update = prices.get(ticker)
        if update is None:
            lines.append(f"  {ticker}: no price yet")
        else:
            lines.append(
                f"  {ticker}: ${update.price:.2f} ({update.change:+.2f}, "
                f"{update.change_percent:+.2f}%)"
            )
    return "\n".join(lines)


def build_context(portfolio: dict, watchlist: list[str]) -> str:
    """The live-state block prepended to the user's message."""
    return f"{_format_portfolio(portfolio)}\n\n{_format_watchlist(watchlist)}"


def build_messages(
    user_message: str,
    portfolio: dict,
    watchlist: list[str],
    history: list[ChatMessage],
) -> list[dict]:
    """Assemble the full message list: system, prior turns, then context + new message."""
    messages: list[dict] = [{"role": "system", "content": SYSTEM_PROMPT}]
    for message in history:
        messages.append({"role": message.role, "content": message.content})
    messages.append(
        {
            "role": "user",
            "content": (
                f"Current portfolio state:\n{build_context(portfolio, watchlist)}\n\n"
                f"User message: {user_message}"
            ),
        }
    )
    return messages
