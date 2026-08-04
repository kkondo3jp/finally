'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { shares } from '@/lib/format';
import type { ChatMessage, ChatTrade, ChatWatchlistChange } from '@/lib/types';

/**
 * Wording is load-bearing: under LLM_MOCK=true (how E2E and demos run) the backend
 * matches `buy|sell <qty> <TICKER>` and `watch|unwatch <TICKER>` as adjacent tokens.
 * "Buy 5 shares of NVDA" and "Add PYPL to my watchlist" both parse to no action, so
 * these one-click prompts must stay in the terse form. See backend/app/llm/mock.py.
 */
const PROMPTS = ['How is my portfolio doing?', 'Buy 5 NVDA', 'Watch PYPL'];

interface ChatPanelProps {
  open: boolean;
  onToggle: () => void;
  onActed: () => void;
}

export function ChatPanel({ open, onToggle, onActed }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, loading]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || loading) return;

    setDraft('');
    setLoading(true);
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', content }]);

    try {
      const res = await api.chat(content);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.message ?? '',
          trades: res.trades ?? undefined,
          watchlist_changes: res.watchlist_changes ?? undefined,
        },
      ]);
      if (res.trades?.length || res.watchlist_changes?.length) onActed();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: err instanceof Error ? err.message : 'The assistant is unavailable.',
          failed: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(draft);
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-label="Open AI assistant"
        className="flex w-9 shrink-0 cursor-pointer flex-col items-center gap-3 border-l border-rule bg-panel py-3 text-faint transition-colors hover:text-accent"
      >
        <span className="text-accent">◆</span>
        <span
          className="eyebrow whitespace-nowrap"
          style={{ writingMode: 'vertical-rl' }}
        >
          Assistant
        </span>
      </button>
    );
  }

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-rule bg-panel xl:w-96">
      <header className="flex h-8 shrink-0 items-center justify-between border-b border-rule px-3">
        <h2 className="eyebrow">
          <span className="mr-1.5 text-accent">◆</span>Assistant
        </h2>
        <button
          type="button"
          onClick={onToggle}
          aria-label="Collapse AI assistant"
          className="text-faint transition-colors hover:text-ink"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M3 1 L7 5 L3 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <div className="space-y-2">
            <p className="text-xs leading-relaxed text-dim">
              Ask about your book, or tell the assistant to trade. It executes immediately.
            </p>
            <div className="space-y-1.5 pt-1">
              {PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void send(p)}
                  className="w-full border border-rule bg-raised px-2.5 py-1.5 text-left text-[11px] text-dim transition-colors hover:border-blue hover:text-ink"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((m) => (
          <Message key={m.id} message={m} />
        ))}

        {loading ? (
          <div role="status" aria-live="polite" className="flex items-center gap-2 text-[11px] text-faint">
            <span className="pulse-dot inline-block h-1.5 w-1.5 rounded-full bg-accent" />
            Thinking…
          </div>
        ) : null}
      </div>

      <form onSubmit={submit} className="shrink-0 border-t border-rule p-2">
        <div className="flex gap-1.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask or instruct…"
            aria-label="Message the assistant"
            disabled={loading}
            className="min-w-0 flex-1 border border-rule bg-raised px-2 py-1.5 text-xs text-ink placeholder:text-faint focus:border-blue focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={loading || !draft.trim()}
            className="bg-purple px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-white transition-colors hover:bg-purple-lift disabled:cursor-not-allowed disabled:opacity-40"
          >
            Send
          </button>
        </div>
      </form>
    </aside>
  );
}

function Message({ message }: { message: ChatMessage }) {
  const isUser = message.role === 'user';

  return (
    <div data-testid={`chat-${message.role}`} className={isUser ? 'pl-6' : ''}>
      <div
        className={`border px-2.5 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
          isUser
            ? 'border-rule-strong bg-raised text-ink'
            : message.failed
              ? 'border-down/40 bg-panel text-down'
              : 'border-rule bg-panel text-ink'
        }`}
      >
        {message.content}
      </div>

      {message.trades?.length || message.watchlist_changes?.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {message.trades?.map((t, i) => <TradeChip key={`t${i}`} trade={t} />)}
          {message.watchlist_changes?.map((c, i) => <WatchChip key={`w${i}`} change={c} />)}
        </div>
      ) : null}
    </div>
  );
}

function TradeChip({ trade }: { trade: ChatTrade }) {
  const failed = Boolean(trade.error) || trade.status === 'rejected' || trade.status === 'failed';

  return (
    <span
      className={`num inline-flex items-center gap-1 border px-1.5 py-0.5 text-[10px] tracking-wide ${
        failed ? 'border-down/50 text-down' : 'border-rule-strong text-dim'
      }`}
    >
      <span aria-hidden="true">{failed ? '✕' : '✓'}</span>
      <span className={failed ? '' : 'text-accent'}>{trade.side?.toUpperCase()}</span>
      {shares(trade.quantity)} {trade.ticker?.toUpperCase()}
      {failed && trade.error ? <span className="text-down">— {trade.error}</span> : null}
    </span>
  );
}

function WatchChip({ change }: { change: ChatWatchlistChange }) {
  return (
    <span className="num inline-flex items-center gap-1 border border-rule-strong px-1.5 py-0.5 text-[10px] tracking-wide text-dim">
      <span aria-hidden="true">✓</span>
      <span className="text-blue">{change.action === 'remove' ? 'REMOVED' : 'ADDED'}</span>
      {change.ticker?.toUpperCase()}
    </span>
  );
}
