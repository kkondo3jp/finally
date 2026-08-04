'use client';

import { useEffect, useState } from 'react';
import { money, num, shares } from '@/lib/format';
import type { PriceMap, Side } from '@/lib/types';

interface TradeBarProps {
  prices: PriceMap;
  initialTicker?: string | null;
  onTrade: (ticker: string, quantity: number, side: Side) => Promise<void>;
}

interface Result {
  ok: boolean;
  text: string;
}

export function TradeBar({ prices, initialTicker, onTrade }: TradeBarProps) {
  const [ticker, setTicker] = useState(initialTicker ?? '');
  const [quantity, setQuantity] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (initialTicker) setTicker(initialTicker);
  }, [initialTicker]);

  const symbol = ticker.trim().toUpperCase();
  const qty = Number(quantity);
  const valid = symbol.length > 0 && Number.isFinite(qty) && qty > 0;
  const price = prices[symbol]?.price ?? null;
  const notional = valid && price != null ? price * qty : null;

  async function submit(side: Side) {
    if (!valid || busy) return;
    setBusy(true);
    setResult(null);
    try {
      await onTrade(symbol, qty, side);
      setResult({
        ok: true,
        text: `${side === 'buy' ? 'Bought' : 'Sold'} ${shares(qty)} ${symbol}${
          price != null ? ` at ${num(price)}` : ''
        }`,
      });
      setQuantity('');
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'Trade rejected' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-t border-rule bg-panel px-3">
      <span className="eyebrow shrink-0">Order</span>

      <input
        value={ticker}
        onChange={(e) => setTicker(e.target.value.toUpperCase())}
        placeholder="SYMBOL"
        aria-label="Ticker"
        maxLength={8}
        className="num w-24 shrink-0 border border-rule bg-raised px-2 py-1.5 text-xs tracking-wider text-ink placeholder:text-faint focus:border-blue focus:outline-none"
      />

      <input
        value={quantity}
        onChange={(e) => setQuantity(e.target.value)}
        placeholder="QTY"
        aria-label="Quantity"
        inputMode="decimal"
        className="num w-24 shrink-0 border border-rule bg-raised px-2 py-1.5 text-xs text-ink placeholder:text-faint focus:border-blue focus:outline-none"
      />

      <span className="num shrink-0 text-[11px] text-faint">
        {notional != null ? `≈ ${money(notional)}` : 'market order'}
      </span>

      <button
        type="button"
        onClick={() => void submit('buy')}
        disabled={!valid || busy}
        className="shrink-0 bg-purple px-4 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-white transition-colors hover:bg-purple-lift disabled:cursor-not-allowed disabled:opacity-40"
      >
        Buy
      </button>

      <button
        type="button"
        onClick={() => void submit('sell')}
        disabled={!valid || busy}
        className="shrink-0 border border-rule-strong px-4 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-dim transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
      >
        Sell
      </button>

      <p
        role="status"
        className={`num truncate text-[11px] ${
          result ? (result.ok ? 'text-up' : 'text-down') : 'text-transparent'
        }`}
      >
        {busy ? 'Working…' : (result?.text ?? '')}
      </p>
    </div>
  );
}
