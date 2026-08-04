"""Structured-output parsing and validation."""

import json

import pytest

from app.llm.client import LLMError, parse_response
from app.llm.schemas import ChatResponse


def test_parses_a_full_response():
    raw = json.dumps(
        {
            "message": "Buying Apple.",
            "trades": [{"ticker": "AAPL", "side": "buy", "quantity": 10}],
            "watchlist_changes": [{"ticker": "PYPL", "action": "add"}],
        }
    )

    response = parse_response(raw)

    assert response.message == "Buying Apple."
    assert response.trades[0].ticker == "AAPL"
    assert response.trades[0].quantity == 10.0
    assert response.watchlist_changes[0].action == "add"


def test_actions_default_to_empty_lists():
    response = parse_response('{"message": "Your cash is $10,000."}')

    assert response.trades == []
    assert response.watchlist_changes == []


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "   ",
        None,
        "not json at all",
        '{"trades": []}',  # message is required
        '{"message": "x", "trades": [{"ticker": "AAPL", "side": "short", "quantity": 1}]}',
        '{"message": "x", "trades": [{"ticker": "AAPL", "side": "buy"}]}',
        '{"message": "x", "watchlist_changes": [{"ticker": "AAPL", "action": "delete"}]}',
    ],
)
def test_malformed_responses_raise_llm_error(raw):
    with pytest.raises(LLMError):
        parse_response(raw)


def test_quantity_accepts_fractional_shares():
    response = ChatResponse.model_validate_json(
        '{"message": "x", "trades": [{"ticker": "AAPL", "side": "sell", "quantity": 0.5}]}'
    )

    assert response.trades[0].quantity == 0.5
