"""Small shared helpers for the persistence layer."""

from __future__ import annotations

from datetime import datetime, timezone


def utc_now_iso() -> str:
    """Current UTC time as an ISO-8601 string, e.g. '2026-08-04T12:34:56.789012+00:00'."""
    return datetime.now(timezone.utc).isoformat()
