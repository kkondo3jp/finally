'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChatPanel } from '@/components/ChatPanel';
import { Header } from '@/components/Header';
import { Heatmap } from '@/components/Heatmap';
import { PnLChart } from '@/components/PnLChart';
import { PositionsTable } from '@/components/PositionsTable';
import { PriceChart } from '@/components/PriceChart';
import { TradeBar } from '@/components/TradeBar';
import { Watchlist } from '@/components/Watchlist';
import { usePriceStream } from '@/hooks/usePriceStream';
import { useTerminalData } from '@/hooks/useTerminalData';
import { liveTotals, livePositions } from '@/lib/portfolio';

export default function TerminalPage() {
  const { prices, series, status } = usePriceStream();
  const { portfolio, history, watchlist, refresh, trade, addTicker, removeTicker } =
    useTerminalData();
  const [selected, setSelected] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(true);

  // The watchlist is the source of truth; the stream fills in before it lands.
  const tickers = useMemo(
    () => (watchlist.length > 0 ? watchlist : Object.keys(prices).sort()),
    [watchlist, prices],
  );

  useEffect(() => {
    if (tickers.length === 0) return;
    setSelected((current) => (current && tickers.includes(current) ? current : tickers[0]));
  }, [tickers]);

  const positions = useMemo(
    () => livePositions(portfolio?.positions ?? [], prices),
    [portfolio, prices],
  );
  const totals = useMemo(() => liveTotals(portfolio, positions), [portfolio, positions]);

  return (
    <div className="flex h-screen flex-col bg-void">
      <Header totals={totals} status={status} />

      <div className="flex min-h-0 flex-1">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            <div className="w-[264px] shrink-0 border-r border-rule lg:w-[300px]">
              <Watchlist
                tickers={tickers}
                prices={prices}
                series={series}
                selected={selected}
                onSelect={setSelected}
                onAdd={addTicker}
                onRemove={removeTicker}
              />
            </div>

            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 border-b border-rule">
                <PriceChart
                  ticker={selected}
                  points={selected ? (series[selected] ?? []) : []}
                  price={selected ? (prices[selected]?.price ?? null) : null}
                />
              </div>

              <div className="grid h-[200px] shrink-0 grid-cols-2 border-b border-rule">
                <div className="border-r border-rule">
                  <Heatmap positions={positions} />
                </div>
                <PnLChart history={history} liveValue={totals.totalValue} />
              </div>

              <div className="h-[184px] shrink-0">
                <PositionsTable
                  positions={positions}
                  selected={selected}
                  onSelect={setSelected}
                />
              </div>
            </div>
          </div>

          <TradeBar prices={prices} initialTicker={selected} onTrade={trade} />
        </main>

        <ChatPanel
          open={chatOpen}
          onToggle={() => setChatOpen((v) => !v)}
          onActed={() => void refresh()}
        />
      </div>
    </div>
  );
}
