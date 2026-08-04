"""Mock-mode keyword routing and determinism."""

import pytest

from app.llm import mock

PORTFOLIO = {
    "cash_balance": 10000.0,
    "positions": [],
    "total_value": 10000.0,
}


def test_mock_mode_is_off_by_default(monkeypatch):
    monkeypatch.delenv(mock.MOCK_ENV_VAR, raising=False)

    assert mock.is_mock_mode() is False


@pytest.mark.parametrize("value", ["true", "TRUE", "1", "yes", "on"])
def test_mock_mode_enabled_by_truthy_values(monkeypatch, value):
    monkeypatch.setenv(mock.MOCK_ENV_VAR, value)

    assert mock.is_mock_mode() is True


@pytest.mark.parametrize("value", ["false", "0", "", "no"])
def test_mock_mode_disabled_by_falsy_values(monkeypatch, value):
    monkeypatch.setenv(mock.MOCK_ENV_VAR, value)

    assert mock.is_mock_mode() is False


def test_plain_message_summarizes_the_portfolio():
    response = mock.generate_response("how am I doing?", PORTFOLIO)

    assert response.trades == []
    assert response.watchlist_changes == []
    assert "$10,000.00" in response.message


def test_buy_keyword_produces_a_trade():
    response = mock.generate_response("please buy 5 aapl for me", PORTFOLIO)

    assert len(response.trades) == 1
    trade = response.trades[0]
    assert (trade.ticker, trade.side, trade.quantity) == ("AAPL", "buy", 5.0)


def test_sell_keyword_supports_fractional_quantities():
    response = mock.generate_response("sell 2.5 TSLA", PORTFOLIO)

    trade = response.trades[0]
    assert (trade.ticker, trade.side, trade.quantity) == ("TSLA", "sell", 2.5)


def test_watch_and_unwatch_keywords_produce_watchlist_changes():
    response = mock.generate_response("watch PYPL and unwatch NFLX", PORTFOLIO)

    assert [(c.ticker, c.action) for c in response.watchlist_changes] == [
        ("PYPL", "add"),
        ("NFLX", "remove"),
    ]


def test_trades_and_watchlist_changes_combine():
    response = mock.generate_response("watch PYPL then buy 1 PYPL", PORTFOLIO)

    assert [(t.ticker, t.side, t.quantity) for t in response.trades] == [("PYPL", "buy", 1.0)]
    assert [(c.ticker, c.action) for c in response.watchlist_changes] == [("PYPL", "add")]


def test_same_input_yields_the_same_output():
    first = mock.generate_response("buy 5 AAPL and watch META", PORTFOLIO)
    second = mock.generate_response("buy 5 AAPL and watch META", PORTFOLIO)

    assert first == second


def test_mock_does_not_need_a_portfolio():
    response = mock.generate_response("hello")

    assert "No portfolio data available." in response.message
