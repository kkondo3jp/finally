'use client';

import { useState, type FormEvent } from 'react';
import { Panel } from './Panel';
import { Sparkline } from './Sparkline';
import { usePriceFlash } from '@/hooks/usePriceFlash';
import { arrow, num, signedPct, toneClass } from '@/lib/format';
import { changePct, type Point } from '@/lib/series';
import type { PriceMap } from '@/lib/types';

interface WatchlistProps {
  tickers: string[];
  prices: PriceMap;
  series: Record<string, Point[]>;
  selected: string | null;
  onSelect: (ticker: string) => void;
  onAdd: (ticker: string) => Promise<void>;
  onRemove: (ticker: string) => Promise<void>;
}

export function Watchlist({
  tickers,
  prices,
  series,
  selected,
  onSelect,
  onAdd,
  onRemove,
}: WatchlistProps) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ticker = draft.trim().toUpperCase();
    if (!ticker || busy) return;

    setBusy(true);
    setError(null);
    try {
      await onAdd(ticker);
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not add ${ticker}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Watchlist"
      meta={<span className="num">{tickers.length}</span>}
      bodyClassName="flex flex-col min-h-0"
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full border-collapse">
          <thead className="sticky top-0 z-10 bg-panel">
            <tr className="border-b border-rule text-left">
              <th className="eyebrow py-1.5 pl-3 pr-2 font-semibold">Sym</th>
              <th className="eyebrow py-1.5 px-2 text-right font-semibold">Last</th>
              <th className="eyebrow py-1.5 px-2 text-right font-semibold" title="Change since page load">
                Sess
              </th>
              <th className="eyebrow py-1.5 pl-2 pr-3 text-right font-semibold">Trend</th>
            </tr>
          </thead>
          <tbody>
            {tickers.map((ticker) => (
              <WatchlistRow
                key={ticker}
                ticker={ticker}
                price={prices[ticker]?.price ?? null}
                points={series[ticker] ?? []}
                selected={selected === ticker}
                onSelect={onSelect}
                onRemove={onRemove}
              />
            ))}
            {tickers.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-xs text-faint">
                  No symbols yet. Add one below to start streaming.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <form onSubmit={submit} className="shrink-0 border-t border-rule p-2">
        <div className="flex gap-1.5">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value.toUpperCase())}
            placeholder="ADD SYMBOL"
            aria-label="Add symbol to watchlist"
            maxLength={8}
            className="num min-w-0 flex-1 border border-rule bg-raised px-2 py-1.5 text-xs tracking-wider text-ink placeholder:text-faint focus:border-blue focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            className="border border-rule-strong bg-raised px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-dim transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
          >
            Add
          </button>
        </div>
        {error ? (
          <p role="alert" className="mt-1.5 text-[11px] text-down">
            {error}
          </p>
        ) : null}
      </form>
    </Panel>
  );
}

interface RowProps {
  ticker: string;
  price: number | null;
  points: Point[];
  selected: boolean;
  onSelect: (ticker: string) => void;
  onRemove: (ticker: string) => Promise<void>;
}

function WatchlistRow({ ticker, price, points, selected, onSelect, onRemove }: RowProps) {
  const flash = usePriceFlash(price);
  const values = points.map((p) => p.p);
  const change = changePct(values);

  return (
    <tr
      data-testid={`watchlist-row-${ticker}`}
      data-selected={selected || undefined}
      onClick={() => onSelect(ticker)}
      className="group cursor-pointer border-b border-rule/60 transition-colors hover:bg-raised"
    >
      <td className="relative py-1.5 pl-3 pr-2">
        {/* The rail is the terminal's cursor — it marks the instrument in focus. */}
        <span
          aria-hidden="true"
          className={`absolute left-0 top-0 h-full w-0.5 ${selected ? 'bg-accent' : 'bg-transparent'}`}
        />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(ticker);
            }}
            className="num text-xs font-semibold tracking-wider text-ink"
          >
            {ticker}
          </button>
          <button
            type="button"
            aria-label={`Remove ${ticker} from watchlist`}
            onClick={(e) => {
              e.stopPropagation();
              void onRemove(ticker);
            }}
            className="text-faint opacity-0 transition-opacity hover:text-down focus-visible:opacity-100 group-hover:opacity-100"
          >
            <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
              <path d="M1 1 L8 8 M8 1 L1 8" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
        </div>
      </td>

      <td
        data-testid={`price-${ticker}`}
        className={`num px-2 py-1.5 text-right text-xs text-ink ${flash}`}
      >
        {price == null ? <span className="text-faint">— · —</span> : num(price)}
      </td>

      <td className={`num px-2 py-1.5 text-right text-[11px] ${toneClass(change)}`}>
        <span aria-hidden="true" className="mr-0.5 text-[9px]">
          {arrow(change)}
        </span>
        {values.length < 2 ? '—' : signedPct(change)}
      </td>

      <td className="py-1.5 pl-2 pr-3 text-right align-middle">
        <div className="flex justify-end">
          <Sparkline values={values} />
        </div>
      </td>
    </tr>
  );
}
