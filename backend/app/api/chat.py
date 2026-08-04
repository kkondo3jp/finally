"""Chat endpoint: LLM turn plus auto-execution of the trades and watchlist changes it returns."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app import db
from app.llm import mock, prompts
from app.llm.client import LLMError
from app.llm.schemas import ChatResponse, TradeInstruction, WatchlistChange
from app.services import portfolio as portfolio_service
from app.services import trading
from app.services import watchlist as watchlist_service

router = APIRouter(prefix="/api/chat", tags=["chat"])


class ChatRequest(BaseModel):
    message: str


async def _generate(user_message: str, portfolio: dict, watchlist: list[str]) -> ChatResponse:
    if mock.is_mock_mode():
        return mock.generate_response(user_message, portfolio)

    history = await db.list_chat_messages(limit=prompts.HISTORY_LIMIT)
    messages = prompts.build_messages(user_message, portfolio, watchlist, history)

    from app.llm import client  # Deferred: importing litellm costs ~10s.

    return await client.complete(messages)


async def _apply_trade(instruction: TradeInstruction) -> dict:
    try:
        result = await trading.execute_trade(
            ticker=instruction.ticker,
            side=instruction.side,
            quantity=instruction.quantity,
        )
    except trading.TradeError as exc:
        return {
            "status": "failed",
            "ticker": instruction.ticker.strip().upper(),
            "side": instruction.side,
            "quantity": instruction.quantity,
            "error": str(exc),
        }
    return {"status": "executed", "summary": result.summary(), **result.to_dict()}


async def _apply_watchlist_change(change: WatchlistChange) -> dict:
    outcome = {"ticker": change.ticker.strip().upper(), "action": change.action}
    try:
        if change.action == "add":
            applied = await watchlist_service.add_to_watchlist(change.ticker)
            detail = None if applied else "already on the watchlist"
        else:
            applied = await watchlist_service.remove_from_watchlist(change.ticker)
            detail = None if applied else "not on the watchlist"
    except watchlist_service.InvalidTickerError as exc:
        return {**outcome, "applied": False, "error": str(exc)}
    return {**outcome, "applied": applied, "detail": detail}


@router.post("")
async def chat(request: ChatRequest) -> dict:
    user_message = request.message.strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Message is required")

    portfolio = await portfolio_service.get_portfolio()
    watchlist = await db.list_watchlist()

    await db.add_chat_message("user", user_message)

    try:
        response = await _generate(user_message, portfolio, watchlist)
    except LLMError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    # Watchlist first: a ticker needs a cached price before it can be traded, so
    # "add PYPL and buy 10" has to work within a single turn.
    watchlist_changes = [await _apply_watchlist_change(c) for c in response.watchlist_changes]
    trades = [await _apply_trade(t) for t in response.trades]

    # The model already claimed the actions succeeded in its prose, so failures have to be
    # appended or the user is told a rejected trade went through.
    message = response.message
    errors = [t["error"] for t in trades if t["status"] == "failed"]
    errors += [c["error"] for c in watchlist_changes if "error" in c]
    if errors:
        message = f"{message}\n\nSome actions could not be completed: " + "; ".join(errors)

    actions = {"trades": trades, "watchlist_changes": watchlist_changes}
    await db.add_chat_message("assistant", message, actions=actions)

    return {"message": message, **actions}
