"""LiteLLM → OpenRouter → Cerebras client for the chat assistant."""

from __future__ import annotations

import asyncio
import logging
import os

from pydantic import ValidationError

from .mock import MOCK_ENV_VAR
from .schemas import ChatResponse

logger = logging.getLogger(__name__)

MODEL = "openrouter/openai/gpt-oss-120b"
EXTRA_BODY = {"provider": {"order": ["cerebras"]}}
API_KEY_ENV_VAR = "OPENROUTER_API_KEY"


class LLMError(Exception):
    """The assistant could not produce a usable response. Message is user-facing."""


def parse_response(raw: str | None) -> ChatResponse:
    """Validate the model's JSON against ChatResponse, raising LLMError if it doesn't fit."""
    if not raw or not raw.strip():
        raise LLMError("The assistant returned an empty response. Please try again.")
    try:
        return ChatResponse.model_validate_json(raw)
    except ValidationError as exc:
        logger.warning("Malformed LLM response: %s", raw[:500])
        raise LLMError("The assistant returned a malformed response. Please try again.") from exc


async def complete(messages: list[dict]) -> ChatResponse:
    """Call the model and return the parsed structured response."""
    if not os.environ.get(API_KEY_ENV_VAR, "").strip():
        raise LLMError(f"{API_KEY_ENV_VAR} is not set, so the AI assistant is unavailable.")

    # Imported here rather than at module scope: litellm costs ~10s to import, which would
    # be paid on every app start and every test run even though most never call the model.
    # It also runs load_dotenv() on import, which pulls the project .env into os.environ and
    # would flip LLM_MOCK on mid-process, so the real environment is restored afterwards.
    mock_setting = os.environ.get(MOCK_ENV_VAR)
    from litellm import completion

    if mock_setting is None:
        os.environ.pop(MOCK_ENV_VAR, None)
    else:
        os.environ[MOCK_ENV_VAR] = mock_setting

    try:
        response = await asyncio.to_thread(
            completion,
            model=MODEL,
            messages=messages,
            response_format=ChatResponse,
            reasoning_effort="low",
            extra_body=EXTRA_BODY,
        )
    except Exception as exc:
        logger.exception("LLM call failed")
        raise LLMError(f"The AI assistant is unreachable: {exc}") from exc

    return parse_response(response.choices[0].message.content)
