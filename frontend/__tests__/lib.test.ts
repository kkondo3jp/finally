import { describe, expect, it } from 'vitest';
import { appendPoint, changePct, extent, linePath, MAX_POINTS, niceTicks, project } from '@/lib/series';
import { squarify } from '@/lib/treemap';
import { liveTotals, livePositions } from '@/lib/portfolio';
import { money, shares, signedMoney, signedPct, toneClass } from '@/lib/format';
import { normalizePayload } from '@/hooks/usePriceStream';
import type { PriceMap } from '@/lib/types';

describe('series', () => {
  it('accumulates points and caps the buffer', () => {
    let points = appendPoint(undefined, { t: 1, p: 10 });
    expect(points).toHaveLength(1);

    for (let i = 0; i < MAX_POINTS + 50; i += 1) {
      points = appendPoint(points, { t: i, p: i });
    }
    expect(points).toHaveLength(MAX_POINTS);
    expect(points[points.length - 1].p).toBe(MAX_POINTS + 49);
  });

  it('gives a flat series a non-zero domain so projection never divides by zero', () => {
    const { min, max } = extent([50, 50, 50]);
    expect(max).toBeGreaterThan(min);

    const coords = project([50, 50, 50], { width: 100, height: 50 });
    expect(coords.every(([, y]) => Number.isFinite(y))).toBe(true);
  });

  it('projects the first and last points to the plot edges, y inverted', () => {
    const coords = project([1, 2, 3], { width: 90, height: 30 });
    expect(coords[0][0]).toBe(0);
    expect(coords[2][0]).toBe(90);
    // Largest value sits highest on screen (smallest y).
    expect(coords[2][1]).toBeLessThan(coords[0][1]);
  });

  it('computes percent change across the window', () => {
    expect(changePct([100, 110])).toBeCloseTo(10);
    expect(changePct([100, 90])).toBeCloseTo(-10);
    expect(changePct([100])).toBe(0);
  });

  it('builds an SVG path and rounds ticks to clean numbers', () => {
    expect(linePath([[0, 0], [10, 5]])).toBe('M 0 0 L 10 5');
    const ticks = niceTicks({ min: 0, max: 100 }, 4);
    expect(ticks[0]).toBe(0);
    expect(ticks).toContain(100);
  });
});

describe('treemap', () => {
  it('tiles the full area without exceeding bounds', () => {
    const rects = squarify(
      [
        { key: 'A', value: 50 },
        { key: 'B', value: 30 },
        { key: 'C', value: 20 },
      ],
      200,
      100,
    );

    expect(rects).toHaveLength(3);
    const area = rects.reduce((sum, r) => sum + r.w * r.h, 0);
    expect(area).toBeCloseTo(200 * 100, 0);

    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(-0.001);
      expect(r.y).toBeGreaterThanOrEqual(-0.001);
      expect(r.x + r.w).toBeLessThanOrEqual(200.001);
      expect(r.y + r.h).toBeLessThanOrEqual(100.001);
    }
  });

  it('sizes rectangles in proportion to value', () => {
    const rects = squarify(
      [
        { key: 'big', value: 75 },
        { key: 'small', value: 25 },
      ],
      100,
      100,
    );
    const big = rects.find((r) => r.key === 'big')!;
    const small = rects.find((r) => r.key === 'small')!;
    expect(big.w * big.h).toBeCloseTo(small.w * small.h * 3, 0);
  });

  it('drops non-positive values and handles an empty book', () => {
    expect(squarify([], 100, 100)).toEqual([]);
    expect(squarify([{ key: 'A', value: 0 }], 100, 100)).toEqual([]);
  });
});

describe('portfolio math', () => {
  const prices: PriceMap = {
    AAPL: { ticker: 'AAPL', price: 200 },
    TSLA: { ticker: 'TSLA', price: 90 },
  };

  const positions = [
    { ticker: 'AAPL', quantity: 10, avg_cost: 180 },
    { ticker: 'TSLA', quantity: 5, avg_cost: 100 },
  ];

  it('values positions at live prices and computes P&L', () => {
    const live = livePositions(positions, prices);

    const aapl = live.find((p) => p.ticker === 'AAPL')!;
    expect(aapl.marketValue).toBe(2000);
    expect(aapl.pnl).toBe(200);
    expect(aapl.pnlPct).toBeCloseTo(11.111, 2);

    const tsla = live.find((p) => p.ticker === 'TSLA')!;
    expect(tsla.pnl).toBe(-50);
    expect(tsla.pnlPct).toBeCloseTo(-10);
  });

  it('sorts by market value and assigns weights summing to 100', () => {
    const live = livePositions(positions, prices);
    expect(live[0].ticker).toBe('AAPL');
    expect(live.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(100);
  });

  it('falls back to cost basis when no price is streaming yet', () => {
    const live = livePositions([{ ticker: 'MSFT', quantity: 2, avg_cost: 400 }], {});
    expect(live[0].price).toBe(400);
    expect(live[0].pnl).toBe(0);
  });

  it('totals cash plus positions', () => {
    const live = livePositions(positions, prices);
    const totals = liveTotals({ cash_balance: 1000, positions, total_value: 0 }, live);

    expect(totals.positionsValue).toBe(2450);
    expect(totals.totalValue).toBe(3450);
    expect(totals.unrealizedPnl).toBe(150);
  });

  it('reports zeroes for an empty book rather than NaN', () => {
    const totals = liveTotals({ cash_balance: 10000, positions: [], total_value: 10000 }, []);
    expect(totals.totalValue).toBe(10000);
    expect(totals.unrealizedPnlPct).toBe(0);
  });
});

describe('formatting', () => {
  it('formats money and signed values', () => {
    expect(money(1234.5)).toBe('$1,234.50');
    expect(signedMoney(12.3)).toBe('+$12.30');
    expect(signedMoney(-12.3)).toBe('−$12.30');
    expect(signedPct(-4.567)).toBe('−4.57%');
    expect(money(null)).toBe('—');
  });

  it('trims trailing zeros on fractional shares', () => {
    expect(shares(12)).toBe('12');
    expect(shares(0.25)).toBe('0.25');
  });

  it('maps sign to a tone class', () => {
    expect(toneClass(1)).toBe('text-up');
    expect(toneClass(-1)).toBe('text-down');
    expect(toneClass(0)).toBe('text-dim');
  });
});

describe('SSE payload normalization', () => {
  it('reads the documented ticker-keyed map', () => {
    const out = normalizePayload({
      AAPL: { ticker: 'AAPL', price: 190.2, previous_price: 190 },
      GOOGL: { ticker: 'GOOGL', price: 175 },
    });
    expect(out.AAPL.price).toBe(190.2);
    expect(out.GOOGL.ticker).toBe('GOOGL');
  });

  it('tolerates array and enveloped shapes, and uppercases tickers', () => {
    expect(normalizePayload([{ ticker: 'msft', price: 400 }]).MSFT.price).toBe(400);
    expect(normalizePayload({ prices: { NVDA: { ticker: 'NVDA', price: 120 } } }).NVDA.price).toBe(120);
  });

  it('drops entries without a usable price', () => {
    const out = normalizePayload({ AAPL: { ticker: 'AAPL', price: 'nope' }, X: null });
    expect(Object.keys(out)).toHaveLength(0);
  });
});
