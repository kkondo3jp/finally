'use client';

import { useEffect, useRef, useState } from 'react';
import { appendPoint, type Point } from '@/lib/series';
import type { ConnectionState, PriceMap, PriceTick } from '@/lib/types';

export interface PriceStream {
  prices: PriceMap;
  series: Record<string, Point[]>;
  status: ConnectionState;
  lastUpdate: number | null;
}

/**
 * The backend is specified to push a ticker-keyed map, but this is the one
 * seam between two independently built services — accept the array and
 * enveloped forms too rather than rendering a blank terminal on a shape drift.
 */
export function normalizePayload(raw: unknown): PriceMap {
  if (!raw || typeof raw !== 'object') return {};

  const source =
    !Array.isArray(raw) && 'prices' in (raw as Record<string, unknown>)
      ? (raw as Record<string, unknown>).prices
      : raw;

  const entries: PriceTick[] = [];
  if (Array.isArray(source)) {
    entries.push(...(source as PriceTick[]));
  } else if (source && typeof source === 'object') {
    for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
      if (value && typeof value === 'object') {
        const tick = value as PriceTick;
        entries.push({ ...tick, ticker: tick.ticker ?? key });
      } else if (typeof value === 'number') {
        entries.push({ ticker: key, price: value });
      }
    }
  }

  const out: PriceMap = {};
  for (const tick of entries) {
    if (!tick?.ticker || typeof tick.price !== 'number' || !Number.isFinite(tick.price)) continue;
    out[tick.ticker.toUpperCase()] = { ...tick, ticker: tick.ticker.toUpperCase() };
  }
  return out;
}

export function usePriceStream(): PriceStream {
  const [prices, setPrices] = useState<PriceMap>({});
  const [series, setSeries] = useState<Record<string, Point[]>>({});
  const [status, setStatus] = useState<ConnectionState>('reconnecting');
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const seriesRef = useRef<Record<string, Point[]>>({});

  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
      setStatus('disconnected');
      return;
    }

    const source = new EventSource('/api/stream/prices');

    source.onopen = () => setStatus('connected');

    source.onmessage = (event: MessageEvent) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }

      const map = normalizePayload(parsed);
      if (Object.keys(map).length === 0) return;

      const now = Date.now();
      const nextSeries = { ...seriesRef.current };
      for (const [ticker, tick] of Object.entries(map)) {
        nextSeries[ticker] = appendPoint(nextSeries[ticker], { t: now, p: tick.price });
      }
      seriesRef.current = nextSeries;

      setStatus('connected');
      setPrices((prev) => ({ ...prev, ...map }));
      setSeries(nextSeries);
      setLastUpdate(now);
    };

    source.onerror = () => {
      setStatus(source.readyState === EventSource.CLOSED ? 'disconnected' : 'reconnecting');
    };

    return () => source.close();
  }, []);

  return { prices, series, status, lastUpdate };
}
