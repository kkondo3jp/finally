'use client';

import { Panel } from './Panel';
import { arrow, money, num, shares, signedMoney, signedPct, toneClass } from '@/lib/format';
import type { LivePosition } from '@/lib/portfolio';

interface PositionsTableProps {
  positions: LivePosition[];
  selected: string | null;
  onSelect: (ticker: string) => void;
}

export function PositionsTable({ positions, selected, onSelect }: PositionsTableProps) {
  const totalPnl = positions.reduce((sum, p) => sum + p.pnl, 0);

  return (
    <Panel
      title="Positions"
      meta={
        <>
          <span className="num text-faint">{positions.length}</span>
          {positions.length > 0 ? (
            <span className={`num ${toneClass(totalPnl)}`}>{signedMoney(totalPnl)}</span>
          ) : null}
        </>
      }
      bodyClassName="overflow-auto"
    >
      {positions.length === 0 ? (
        <div className="flex h-full min-h-16 items-center justify-center px-4 text-center text-xs text-faint">
          No open positions. Use the trade bar below to buy your first symbol.
        </div>
      ) : (
        <table className="w-full border-collapse">
          <thead className="sticky top-0 z-10 bg-panel">
            <tr className="border-b border-rule">
              <th className="eyebrow py-1.5 pl-3 pr-2 text-left font-semibold">Sym</th>
              <th className="eyebrow py-1.5 px-2 text-right font-semibold">Qty</th>
              <th className="eyebrow py-1.5 px-2 text-right font-semibold">Avg cost</th>
              <th className="eyebrow py-1.5 px-2 text-right font-semibold">Last</th>
              <th className="eyebrow py-1.5 px-2 text-right font-semibold">Value</th>
              <th className="eyebrow py-1.5 px-2 text-right font-semibold">Unreal P&amp;L</th>
              <th className="eyebrow py-1.5 pl-2 pr-3 text-right font-semibold">Chg</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => (
              <tr
                key={p.ticker}
                data-testid={`position-${p.ticker}`}
                onClick={() => onSelect(p.ticker)}
                className="cursor-pointer border-b border-rule/60 transition-colors hover:bg-raised"
              >
                <td className="relative py-1.5 pl-3 pr-2">
                  <span
                    aria-hidden="true"
                    className={`absolute left-0 top-0 h-full w-0.5 ${
                      selected === p.ticker ? 'bg-accent' : 'bg-transparent'
                    }`}
                  />
                  <span className="num text-xs font-semibold tracking-wider text-ink">
                    {p.ticker}
                  </span>
                </td>
                <td className="num px-2 py-1.5 text-right text-[11px] text-dim">
                  {shares(p.quantity)}
                </td>
                <td className="num px-2 py-1.5 text-right text-[11px] text-dim">
                  {num(p.avg_cost)}
                </td>
                <td className="num px-2 py-1.5 text-right text-[11px] text-ink">{num(p.price)}</td>
                <td className="num px-2 py-1.5 text-right text-[11px] text-ink">
                  {money(p.marketValue)}
                </td>
                <td className={`num px-2 py-1.5 text-right text-[11px] ${toneClass(p.pnl)}`}>
                  {signedMoney(p.pnl)}
                </td>
                <td className={`num py-1.5 pl-2 pr-3 text-right text-[11px] ${toneClass(p.pnl)}`}>
                  <span aria-hidden="true" className="mr-0.5 text-[9px]">
                    {arrow(p.pnl)}
                  </span>
                  {signedPct(p.pnlPct)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
