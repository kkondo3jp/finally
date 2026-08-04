'use client';

import { useState } from 'react';
import { Panel } from './Panel';
import { useSize } from '@/hooks/useSize';
import { money, signedMoney, signedPct } from '@/lib/format';
import { squarify } from '@/lib/treemap';
import type { LivePosition } from '@/lib/portfolio';

const GAP = 2;

/**
 * Diverging scale: two opposite hues with a neutral gray midpoint, five classes,
 * equal steps per arm. Every cell also prints its signed % so the sign never
 * rests on hue alone, and the positions table is the table-view twin.
 */
const CLASSES = [
  { limit: -2, fill: 'var(--color-down-fill)', label: 'Loss > 2%' },
  { limit: 0, fill: 'color-mix(in srgb, var(--color-down-fill) 42%, var(--color-raised))', label: 'Loss' },
  { limit: 0, fill: 'var(--color-raised)', label: 'Flat' },
  { limit: 2, fill: 'color-mix(in srgb, var(--color-up-fill) 42%, var(--color-raised))', label: 'Gain' },
  { limit: Infinity, fill: 'var(--color-up-fill)', label: 'Gain > 2%' },
];

export function fillFor(pnlPct: number): string {
  if (pnlPct <= -2) return CLASSES[0].fill;
  if (pnlPct < 0) return CLASSES[1].fill;
  if (pnlPct === 0) return CLASSES[2].fill;
  if (pnlPct < 2) return CLASSES[3].fill;
  return CLASSES[4].fill;
}

interface HeatmapProps {
  positions: LivePosition[];
}

export function Heatmap({ positions }: HeatmapProps) {
  const [ref, size] = useSize<HTMLDivElement>({ width: 360, height: 200 });
  const [hovered, setHovered] = useState<string | null>(null);

  const rects = squarify(
    positions.map((p) => ({ key: p.ticker, value: p.marketValue })),
    size.width,
    size.height,
  );
  const byTicker = new Map(positions.map((p) => [p.ticker, p]));
  const active = hovered ? byTicker.get(hovered) : null;

  return (
    <Panel
      title="Allocation"
      meta={
        <div className="flex items-center gap-1" aria-label="Scale: loss to gain">
          <span className="text-faint">Loss</span>
          {CLASSES.map((c) => (
            <span
              key={c.label}
              title={c.label}
              className="inline-block h-2 w-3 border border-rule"
              style={{ background: c.fill }}
            />
          ))}
          <span className="text-faint">Gain</span>
        </div>
      }
      bodyClassName="relative"
    >
      <div ref={ref} className="absolute inset-0">
        {positions.length === 0 ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-faint">
            No positions yet. Buy a symbol to see allocation.
          </div>
        ) : (
          <>
            <svg width={size.width} height={size.height} role="img" aria-label="Position allocation sized by market value, colored by profit and loss">
              {rects.map((r) => {
                const position = byTicker.get(r.key);
                if (!position) return null;
                const w = Math.max(0, r.w - GAP);
                const h = Math.max(0, r.h - GAP);
                const showTicker = w >= 34 && h >= 18;
                const showPct = w >= 52 && h >= 32;

                return (
                  <g
                    key={r.key}
                    onMouseEnter={() => setHovered(r.key)}
                    onMouseLeave={() => setHovered(null)}
                    data-testid={`heat-${r.key}`}
                  >
                    <rect
                      x={r.x + GAP / 2}
                      y={r.y + GAP / 2}
                      width={w}
                      height={h}
                      fill={fillFor(position.pnlPct)}
                    />
                    {showTicker ? (
                      <text
                        x={r.x + GAP / 2 + 6}
                        y={r.y + GAP / 2 + 14}
                        className="num"
                        fontSize="11"
                        fontWeight="600"
                        fill="#ffffff"
                      >
                        {r.key}
                      </text>
                    ) : null}
                    {showPct ? (
                      <text
                        x={r.x + GAP / 2 + 6}
                        y={r.y + GAP / 2 + 27}
                        className="num"
                        fontSize="10"
                        fill="rgba(255,255,255,0.82)"
                      >
                        {signedPct(position.pnlPct)}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>

            {active ? (
              <div className="pointer-events-none absolute bottom-2 left-2 z-20 border border-rule-strong bg-void px-2 py-1.5">
                <div className="num text-xs font-semibold text-ink">{active.ticker}</div>
                <div className="num text-[10px] text-dim">
                  {money(active.marketValue)} · {active.weight.toFixed(1)}% of book
                </div>
                <div className="num text-[10px] text-dim">
                  {signedMoney(active.pnl)} ({signedPct(active.pnlPct)})
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </Panel>
  );
}
