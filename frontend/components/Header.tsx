'use client';

import { usePriceFlash } from '@/hooks/usePriceFlash';
import { money, signedMoney, signedPct } from '@/lib/format';
import type { LiveTotals } from '@/lib/portfolio';
import type { ConnectionState } from '@/lib/types';

const STATUS: Record<ConnectionState, { label: string; color: string }> = {
  connected: { label: 'Live', color: 'var(--color-up)' },
  reconnecting: { label: 'Reconnecting', color: 'var(--color-accent)' },
  disconnected: { label: 'Offline', color: 'var(--color-down)' },
};

interface HeaderProps {
  totals: LiveTotals;
  status: ConnectionState;
}

export function Header({ totals, status }: HeaderProps) {
  const flash = usePriceFlash(totals.totalValue);
  const state = STATUS[status];

  return (
    <header className="flex h-12 shrink-0 items-center gap-4 border-b border-rule bg-panel px-3">
      <div className="flex shrink-0 items-baseline gap-1.5">
        <span aria-hidden="true" className="text-accent">
          ◆
        </span>
        <span className="text-sm font-semibold tracking-[0.2em] text-ink">FINALLY</span>
      </div>

      <div
        className="flex shrink-0 items-center gap-1.5"
        role="status"
        aria-label={`Market data ${state.label}`}
        data-status={status}
      >
        <span
          data-testid="connection-dot"
          aria-hidden="true"
          className={`inline-block h-2 w-2 rounded-full ${status === 'connected' ? 'pulse-dot' : ''}`}
          style={{ background: state.color }}
        />
        <span className="eyebrow">{state.label}</span>
      </div>

      <div className="ml-auto flex items-center gap-4 sm:gap-6">
        <Stat label="Cash" value={money(totals.cash)} />
        <Stat label="Positions" value={money(totals.positionsValue)} />
        <Stat
          label="Unrealized"
          value={signedMoney(totals.unrealizedPnl)}
          sub={signedPct(totals.unrealizedPnlPct)}
          tone={totals.unrealizedPnl}
        />

        <div className={`border-l border-rule pl-4 text-right ${flash}`}>
          <div className="eyebrow">Total value</div>
          <div className="num text-xl font-semibold leading-tight text-ink" data-testid="total-value">
            {money(totals.totalValue)}
          </div>
        </div>
      </div>
    </header>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: number;
}) {
  const toneClass = tone == null || tone === 0 ? 'text-ink' : tone > 0 ? 'text-up' : 'text-down';

  return (
    <div className="hidden text-right sm:block">
      <div className="eyebrow">{label}</div>
      <div className={`num text-xs font-semibold leading-tight ${toneClass}`}>
        {value}
        {sub ? <span className="ml-1 text-[10px] font-normal opacity-70">{sub}</span> : null}
      </div>
    </div>
  );
}
