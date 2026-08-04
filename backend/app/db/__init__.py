"""SQLite persistence layer for FinAlly.

The database initializes itself lazily on first use: tables are created and default
data (a $10,000 profile and the ten default watchlist tickers) is seeded if absent.
The file path comes from FINALLY_DB_PATH, defaulting to <repo_root>/db/finally.db.

All callers should use the functions exported here rather than writing SQL.
"""

from .connection import (
    DB_PATH_ENV_VAR,
    DEFAULT_DB_PATH,
    connect,
    get_db_path,
    initialize,
    reset_initialization_state,
    set_db_path,
)
from .models import (
    DEFAULT_USER_ID,
    ChatMessage,
    Position,
    Snapshot,
    Trade,
    UserProfile,
    WatchlistEntry,
)
from .repository import (
    add_chat_message,
    add_watchlist_ticker,
    delete_position,
    get_cash_balance,
    get_position,
    get_user_profile,
    list_chat_messages,
    list_positions,
    list_snapshots,
    list_trades,
    list_watchlist,
    list_watchlist_entries,
    record_snapshot,
    record_trade,
    remove_watchlist_ticker,
    set_cash_balance,
    upsert_position,
)
from .schema import DEFAULT_CASH_BALANCE, DEFAULT_WATCHLIST

__all__ = [
    # Connection / lifecycle
    "DB_PATH_ENV_VAR",
    "DEFAULT_DB_PATH",
    "connect",
    "get_db_path",
    "initialize",
    "reset_initialization_state",
    "set_db_path",
    # Models
    "DEFAULT_USER_ID",
    "ChatMessage",
    "Position",
    "Snapshot",
    "Trade",
    "UserProfile",
    "WatchlistEntry",
    # Seed constants
    "DEFAULT_CASH_BALANCE",
    "DEFAULT_WATCHLIST",
    # Profile / cash
    "get_user_profile",
    "get_cash_balance",
    "set_cash_balance",
    # Watchlist
    "list_watchlist",
    "list_watchlist_entries",
    "add_watchlist_ticker",
    "remove_watchlist_ticker",
    # Positions
    "list_positions",
    "get_position",
    "upsert_position",
    "delete_position",
    # Trades
    "record_trade",
    "list_trades",
    # Snapshots
    "record_snapshot",
    "list_snapshots",
    # Chat
    "add_chat_message",
    "list_chat_messages",
]
