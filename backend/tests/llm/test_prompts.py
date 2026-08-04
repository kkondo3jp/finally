"""Prompt assembly: system message, portfolio context, and conversation history."""

import pytest

from app import state
from app.db.models import ChatMessage
from app.llm import prompts

PORTFOLIO = {
    "cash_balance": 8100.0,
    "total_value": 10000.0,
    "unrealized_pnl": 100.0,
    "unrealized_pnl_percent": 5.26,
    "positions": [
        {
            "ticker": "AAPL",
            "quantity": 10,
            "avg_cost": 190.0,
            "current_price": 200.0,
            "market_value": 2000.0,
            "unrealized_pnl": 100.0,
            "unrealized_pnl_percent": 5.26,
        }
    ],
}


@pytest.fixture(autouse=True)
def price_cache():
    state.reset_state()
    cache = state.get_price_cache()
    cache.update("AAPL", 190.0)
    cache.update("AAPL", 200.0)
    yield cache
    state.reset_state()


def test_context_includes_positions_cash_and_live_prices():
    context = prompts.build_context(PORTFOLIO, ["AAPL", "MSFT"])

    assert "$8,100.00" in context
    assert "AAPL: 10 shares @ avg $190.00, now $200.00" in context
    assert "AAPL: $200.00 (+10.00, +5.26%)" in context
    assert "MSFT: no price yet" in context


def test_context_handles_an_all_cash_portfolio():
    context = prompts.build_context({**PORTFOLIO, "positions": []}, [])

    assert "Positions: none" in context
    assert "Watchlist: empty." in context


def test_messages_start_with_the_system_prompt_and_end_with_the_user_turn():
    history = [
        ChatMessage("1", "default", "user", "hi", None, "t0"),
        ChatMessage("2", "default", "assistant", "hello", None, "t1"),
    ]

    messages = prompts.build_messages("buy apple", PORTFOLIO, ["AAPL"], history)

    assert messages[0]["role"] == "system"
    assert "FinAlly" in messages[0]["content"]
    assert [m["role"] for m in messages] == ["system", "user", "assistant", "user"]
    assert messages[1]["content"] == "hi"
    assert "User message: buy apple" in messages[-1]["content"]
    assert "$8,100.00" in messages[-1]["content"]
