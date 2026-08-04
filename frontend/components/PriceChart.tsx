'use client';

import { useState } from 'react';
import { Panel } from './Panel';
import { useSize } from '@/hooks/useSize';
import { usePriceFlash } from '@/hooks/usePriceFlash';
import { arrow, clockTime, num, signedPct, toneClass } from '@/lib/format';
import { areaPath, changePct, extent, linePath, niceTicks, project, type Point } from '@/lib/series';

const PAD_LEFT = 8;
const PAD_RIGHT = 56;
const PAD_TOP = 14;
const PAD_BOTTOM = 20;

interface PriceChartProps {
  ticker: string | null;
  points: Point[];
  price: number | null;
}

export function PriceChart({ ticker, points, price }: PriceChartProps) {
  const [ref, size] = useSize<HTMLDivElement>({ width: 720, height: 260 });
  const [hover, setHover] = useState<number | null>(null);
  const flash = usePriceFlash(price);

  const values = points.map((p) => p.p);
  const change = changePct(values);
  const rising = change >= 0;
  const tone = rising ? 'var(--color-up)' : 'var(--color-down)';

  const plotW = Math.max(1, size.width - PAD_LEFT - PAD_RIGHT);
  const domain = extent(values);
  const coords = project(values, {
    width: plotW,
    height: size.height,
    padTop: PAD_TOP,
    padBottom: PAD_BOTTOM,
  });
  const ticks = niceTicks(domain, 4);
  const yFor = (v: number) => {
    const span = domain.max - domain.min;
    const plotH = Math.max(1, size.height - PAD_TOP - PAD_BOTTOM);
    return PAD_TOP + (1 - (v - domain.min) / span) * plotH;
  };

  const hoverIndex = hover != null ? clamp(hover, 0, coords.length - 1) : null;
  const hoverCoord = hoverIndex != null ? coords[hoverIndex] : null;
  const hoverPoint = hoverIndex != null ? points[hoverIndex] : null;

  function handleMove(event: React.MouseEvent<SVGSVGElement>) {
    if (coords.length < 2) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left - PAD_LEFT;
    const ratio = clamp(x / plotW, 0, 1);
    setHover(Math.round(ratio * (coords.length - 1)));
  }

  return (
    <Panel
      title={ticker ? `${ticker} · Live` : 'Chart'}
      meta={
        ticker ? (
          <>
            <span className="num text-faint">{values.length} ticks</span>
            <span className={`num ${toneClass(change)}`}>
              <span aria-hidden="true" className="mr-0.5">
                {arrow(change)}
              </span>
              {values.length < 2 ? '—' : signedPct(change)}
            </span>
            <span className={`num text-sm font-semibold text-ink ${flash}`}>
              {price == null ? '—' : num(price)}
            </span>
          </>
        ) : null
      }
      bodyClassName="relative"
    >
      <div ref={ref} className="absolute inset-0">
        {values.length < 2 ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-faint">
            {ticker
              ? 'Accumulating ticks — the chart fills in as prices stream.'
              : 'Select a symbol from the watchlist.'}
          </div>
        ) : (
          <>
            <svg
              width={size.width}
              height={size.height}
              role="img"
              aria-label={`${ticker} price since page load, ${signedPct(change)}`}
              onMouseMove={handleMove}
              onMouseLeave={() => setHover(null)}
            >
              <defs>
                <linearGradient id="price-wash" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={tone} stopOpacity="0.13" />
                  <stop offset="100%" stopColor={tone} stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Hairline grid, solid, one step off the surface */}
              {ticks.map((t) => (
                <g key={t}>
                  <line
                    x1={PAD_LEFT}
                    y1={yFor(t)}
                    x2={PAD_LEFT + plotW}
                    y2={yFor(t)}
                    stroke="var(--color-rule)"
                    strokeWidth={1}
                  />
                  <text
                    x={PAD_LEFT + plotW + 6}
                    y={yFor(t) + 3}
                    className="num"
                    fontSize="9"
                    fill="var(--color-faint)"
                  >
                    {num(t)}
                  </text>
                </g>
              ))}

              <g transform={`translate(${PAD_LEFT},0)`}>
                <path d={areaPath(coords, size.height - PAD_BOTTOM)} fill="url(#price-wash)" />
                <path
                  d={linePath(coords)}
                  fill="none"
                  stroke={tone}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <circle
                  cx={coords[coords.length - 1][0]}
                  cy={coords[coords.length - 1][1]}
                  r={4}
                  fill={tone}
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
              </g>
            </svg>

            {hoverCoord && hoverPoint ? (
              <div
                role="status"
                className="pointer-events-none absolute z-20 -translate-x-1/2 border border-rule-strong bg-void px-2 py-1 shadow-lg"
                style={{
                  left: clamp(hoverCoord[0] + PAD_LEFT, 44, Math.max(44, size.width - 44)),
                  top: 4,
                }}
              >
                <div className="num text-xs font-semibold text-ink">{num(hoverPoint.p)}</div>
                <div className="num text-[10px] text-faint">
                  {clockTime(new Date(hoverPoint.t).toISOString())}
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </Panel>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
