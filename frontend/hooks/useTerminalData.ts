'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, asList } from '@/lib/api';
import type { Portfolio, PortfolioSnapshot, Side, WatchlistEntry } from '@/lib/types';

const HISTORY_POLL_MS = 30_000;

export interface TerminalData {
  portfolio: Portfolio | null;
  history: PortfolioSnapshot[];
  watchlist: string[];
  ready: boolean;
  refresh: () => Promise<void>;
  trade: (ticker: string, quantity: number, side: Side) => Promise<void>;
  addTicker: (ticker: string) => Promise<void>;
  removeTicker: (ticker: string) => Promise<void>;
}

export function useTerminalData(): TerminalData {
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [history, setHistory] = useState<PortfolioSnapshot[]>([]);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  const loadPortfolio = useCallback(async () => {
    const data = await api.portfolio();
    setPortfolio({
      ...data,
      positions: asList<Portfolio['positions'][number]>(data?.positions, 'positions'),
    });
  }, []);

  const loadWatchlist = useCallback(async () => {
    const data = await api.watchlist();
    const entries = asList<WatchlistEntry | string>(data, 'watchlist');
    setWatchlist(
      entries
        .map((e) => (typeof e === 'string' ? e : e?.ticker))
        .filter((t): t is string => Boolean(t))
        .map((t) => t.toUpperCase()),
    );
  }, []);

  const loadHistory = useCallback(async () => {
    const data = await api.history();
    setHistory(asList<PortfolioSnapshot>(data, 'snapshots'));
  }, []);

  const refresh = useCallback(async () => {
    await Promise.allSettled([loadPortfolio(), loadWatchlist(), loadHistory()]);
    setReady(true);
  }, [loadPortfolio, loadWatchlist, loadHistory]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Snapshots are written server-side every 30s; match that cadence.
  useEffect(() => {
    const id = setInterval(() => void loadHistory(), HISTORY_POLL_MS);
    return () => clearInterval(id);
  }, [loadHistory]);

  const trade = useCallback(
    async (ticker: string, quantity: number, side: Side) => {
      await api.trade(ticker, quantity, side);
      await Promise.allSettled([loadPortfolio(), loadHistory()]);
    },
    [loadPortfolio, loadHistory],
  );

  const addTicker = useCallback(
    async (ticker: string) => {
      await api.addTicker(ticker);
      await loadWatchlist();
    },
    [loadWatchlist],
  );

  const removeTicker = useCallback(
    async (ticker: string) => {
      await api.removeTicker(ticker);
      await loadWatchlist();
    },
    [loadWatchlist],
  );

  return { portfolio, history, watchlist, ready, refresh, trade, addTicker, removeTicker };
}
