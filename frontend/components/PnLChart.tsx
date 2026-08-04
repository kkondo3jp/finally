'use client';

import { useState } from 'react';
import { Panel } from './Panel';
import { useSize } from '@/hooks/useSize';
import { clockTime, money, signedMoney, signedPct } from '@/lib/format';
import { areaPath, extent, linePath, project } from '@/lib/series';
import type { PortfolioSnapshot } from '@/lib/types';

const PAD_TOP = 12;
const PAD_BOTTOM = 14;
const PAD_RIGHT = 8;

interface PnLChartProps {
  history: PortfolioSnapshot[];
  liveValue: number | null;
}

export function PnLChart({ history, liveValue }: PnLChartProps) {
  const [ref, size] = useSize<HTMLDivElement>({ width: 360, height: 200 });
  const [hover, setHover] = useState<number | null>(null);

  // The newest snapshot is up to 30s stale; pin the live total on the end.
  const rows: PortfolioSnapshot[] = [...history];
  if (liveValue != null && Number.isFinite(liveValue)) {
    rows.push({ total_value: liveValue, recorded_at: new Date().toISOString() });
  }

  const values = rows.map((r) => r.total_value).filter((v) => Number.isFinite(v));
  const opening = values[0] ?? 0;
  const latest = values[values.length - 1] ?? 0;
  const delta = latest - opening;
  const deltaPct = opening === 0 ? 0 : (delta / opening) * 100;

  const plotW = Math.max(1, size.width - PAD_RIGHT);
  // Keep the opening level inside the domain so the reference line always shows.
  const domain = extent([...values, opening]);
  const coords = project(values, {
    width: plotW,
    height: size.height,
    padTop: PAD_TOP,
    padBottom: PAD_BOTTOM,
    domain,
  });
  const openingY =
    PAD_TOP +
    (1 - (opening - domain.min) / (domain.max - domain.min)) *
      Math.max(1, size.height - PAD_TOP - PAD_BOTTOM);

  const hoverIndex = hover != null ? Math.min(Math.max(hover, 0), coords.length - 1) : null;
  const hoverCoord = hoverIndex != null ? coords[hoverIndex] : null;
  const hoverRow = hoverIndex != null ? rows[hoverIndex] : null;

  return (
    <Panel
      title="Portfolio value"
      meta={
        values.length > 1 ? (
          <span className={`num ${delta >= 0 ? 'text-up' : 'text-down'}`}>
            <span aria-hidden="true" className="mr-0.5">
              {delta >= 0 ? '▲' : '▼'}
            </span>
            {signedMoney(delta)} ({signedPct(deltaPct)})
          </span>
        ) : null
      }
      bodyClassName="relative"
    >
      <div ref={ref} className="absolute inset-0">
        {values.length < 2 ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-faint">
            Building history — a snapshot is recorded every 30 seconds.
          </div>
        ) : (
          <>
            <svg
              width={size.width}
              height={size.height}
              role="img"
              aria-label={`Portfolio value over time, ${signedMoney(delta)} since first snapshot`}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.min(Math.max((e.clientX - rect.left) / plotW, 0), 1);
                setHover(Math.round(ratio * (coords.length - 1)));
              }}
              onMouseLeave={() => setHover(null)}
            >
              <defs>
                <linearGradient id="pnl-wash" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
                </linearGradient>
              </defs>

              <line
                x1={0}
                y1={openingY}
                x2={plotW}
                y2={openingY}
                stroke="var(--color-rule-strong)"
                strokeWidth={1}
              />
              <text x={2} y={openingY - 4} className="num" fontSize="9" fill="var(--color-faint)">
                open {money(opening, 0)}
              </text>

              <path d={areaPath(coords, size.height - PAD_BOTTOM)} fill="url(#pnl-wash)" />
              <path
                d={linePath(coords)}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <circle
                cx={coords[coords.length - 1][0]}
                cy={coords[coords.length - 1][1]}
                r={4}
                fill="var(--color-accent)"
                stroke="var(--color-panel)"
                strokeWidth={2}
              />

              {hoverCoord ? (
                <g>
                  <line
                    x1={hoverCoord[0]}
                    y1={PAD_TOP}
                    x2={hoverCoord[0]}
                    y2={size.height - PAD_BOTTOM}
                    stroke="var(--color-blue)"
                    strokeWidth={1}
                  />
                  <circle
                    cx={hoverCoord[0]}
                    cy={hoverCoord[1]}
                    r={4}
                    fill="var(--color-blue)"
                    stroke="var(--color-panel)"
                    strokeWidth={2}
                  />
                </g>
              ) : null}
            </svg>

            {hoverCoord && hoverRow ? (
              <div
                className="pointer-events-none absolute top-1 z-20 -translate-x-1/2 border border-rule-strong bg-void px-2 py-1"
                style={{
                  left: Math.min(Math.max(hoverCoord[0], 48), Math.max(48, size.width - 48)),
                }}
              >
                <div className="num text-xs font-semibold text-ink">
                  {money(hoverRow.total_value)}
                </div>
                <div className="num text-[10px] text-faint">{clockTime(hoverRow.recorded_at)}</div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </Panel>
  );
}
