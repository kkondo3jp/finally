import { changePct, linePath, project } from '@/lib/series';

interface SparklineProps {
  values: number[];
  width?: number;
  height?: number;
}

/**
 * Single-series micro-chart, so no legend — the row's ticker and change % name it.
 * Tone follows the net change across the accumulated window.
 */
export function Sparkline({ values, width = 78, height = 22 }: SparklineProps) {
  if (values.length < 2) {
    return (
      <svg
        width={width}
        height={height}
        aria-hidden="true"
        data-testid="sparkline-empty"
        className="overflow-visible"
      >
        <line
          x1={0}
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="var(--color-rule)"
          strokeWidth={1}
        />
      </svg>
    );
  }

  const coords = project(values, { width, height, padTop: 3, padBottom: 3 });
  const rising = changePct(values) >= 0;
  const stroke = rising ? 'var(--color-up)' : 'var(--color-down)';
  const [endX, endY] = coords[coords.length - 1];

  return (
    <svg width={width} height={height} aria-hidden="true" className="overflow-visible">
      <path d={linePath(coords)} fill="none" stroke={stroke} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      {/* 2px surface ring keeps the end-dot legible where it crosses the line */}
      <circle cx={endX} cy={endY} r={3} fill={stroke} stroke="var(--color-panel)" strokeWidth={2} />
    </svg>
  );
}
