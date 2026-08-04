import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TradeBar } from '@/components/TradeBar';
import { PositionsTable } from '@/components/PositionsTable';
import { Header } from '@/components/Header';
import { livePositions, liveTotals } from '@/lib/portfolio';
import type { PriceMap } from '@/lib/types';

const prices: PriceMap = { AAPL: { ticker: 'AAPL', price: 200 } };

describe('TradeBar', () => {
  it('sends the ticker, quantity and side the user chose', async () => {
    const onTrade = vi.fn().mockResolvedValue(undefined);
    render(<TradeBar prices={prices} onTrade={onTrade} />);

    await userEvent.type(screen.getByLabelText('Ticker'), 'aapl');
    await userEvent.type(screen.getByLabelText('Quantity'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Buy' }));

    expect(onTrade).toHaveBeenCalledWith('AAPL', 10, 'buy');
  });

  it('sends a sell with the same payload shape', async () => {
    const onTrade = vi.fn().mockResolvedValue(undefined);
    render(<TradeBar prices={prices} onTrade={onTrade} />);

    await userEvent.type(screen.getByLabelText('Ticker'), 'AAPL');
    await userEvent.type(screen.getByLabelText('Quantity'), '2.5');
    await userEvent.click(screen.getByRole('button', { name: 'Sell' }));

    expect(onTrade).toHaveBeenCalledWith('AAPL', 2.5, 'sell');
  });

  it('previews the notional from the live price', async () => {
    render(<TradeBar prices={prices} onTrade={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Ticker'), 'AAPL');
    await userEvent.type(screen.getByLabelText('Quantity'), '3');

    expect(screen.getByText('≈ $600.00')).toBeInTheDocument();
  });

  it('keeps both actions disabled until a symbol and a positive quantity exist', async () => {
    render(<TradeBar prices={prices} onTrade={vi.fn()} />);
    const buy = screen.getByRole('button', { name: 'Buy' });
    expect(buy).toBeDisabled();

    await userEvent.type(screen.getByLabelText('Ticker'), 'AAPL');
    expect(buy).toBeDisabled();

    await userEvent.type(screen.getByLabelText('Quantity'), '0');
    expect(buy).toBeDisabled();
  });

  it('confirms a fill and clears the quantity', async () => {
    const onTrade = vi.fn().mockResolvedValue(undefined);
    render(<TradeBar prices={prices} onTrade={onTrade} />);

    await userEvent.type(screen.getByLabelText('Ticker'), 'AAPL');
    await userEvent.type(screen.getByLabelText('Quantity'), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Buy' }));

    expect(await screen.findByText(/Bought 4 AAPL at 200\.00/)).toBeInTheDocument();
    expect(screen.getByLabelText('Quantity')).toHaveValue('');
  });

  it('reports the rejection reason and keeps the quantity for a retry', async () => {
    const onTrade = vi.fn().mockRejectedValue(new Error('Insufficient cash'));
    render(<TradeBar prices={prices} onTrade={onTrade} />);

    await userEvent.type(screen.getByLabelText('Ticker'), 'AAPL');
    await userEvent.type(screen.getByLabelText('Quantity'), '999');
    await userEvent.click(screen.getByRole('button', { name: 'Buy' }));

    expect(await screen.findByText('Insufficient cash')).toBeInTheDocument();
    expect(screen.getByLabelText('Quantity')).toHaveValue('999');
  });
});

describe('PositionsTable', () => {
  const positions = livePositions(
    [
      { ticker: 'AAPL', quantity: 10, avg_cost: 180 },
      { ticker: 'TSLA', quantity: 5, avg_cost: 100 },
    ],
    { AAPL: { ticker: 'AAPL', price: 200 }, TSLA: { ticker: 'TSLA', price: 90 } },
  );

  it('shows quantity, cost, live price and P&L for each holding', () => {
    render(<PositionsTable positions={positions} selected="AAPL" onSelect={vi.fn()} />);

    const row = screen.getByTestId('position-AAPL');
    expect(row).toHaveTextContent('10');
    expect(row).toHaveTextContent('180.00');
    expect(row).toHaveTextContent('200.00');
    expect(row).toHaveTextContent('+$200.00');
    expect(row).toHaveTextContent('+11.11%');
  });

  it('renders a loss with the down tone and a down arrow', () => {
    render(<PositionsTable positions={positions} selected={null} onSelect={vi.fn()} />);

    const row = screen.getByTestId('position-TSLA');
    expect(row).toHaveTextContent('−$50.00');
    expect(row).toHaveTextContent('▼');
    expect(row.querySelector('.text-down')).toBeTruthy();
  });

  it('selects the ticker when a row is clicked', async () => {
    const onSelect = vi.fn();
    render(<PositionsTable positions={positions} selected={null} onSelect={onSelect} />);

    await userEvent.click(screen.getByTestId('position-TSLA'));
    expect(onSelect).toHaveBeenCalledWith('TSLA');
  });

  it('invites a first trade when there are no positions', () => {
    render(<PositionsTable positions={[]} selected={null} onSelect={vi.fn()} />);
    expect(screen.getByText(/No open positions/i)).toBeInTheDocument();
  });
});

describe('Header', () => {
  const totals = liveTotals(
    { cash_balance: 8000, positions: [], total_value: 0 },
    livePositions([{ ticker: 'AAPL', quantity: 10, avg_cost: 180 }], prices),
  );

  it('leads with the live total value and breaks out cash', () => {
    render(<Header totals={totals} status="connected" />);
    expect(screen.getByTestId('total-value')).toHaveTextContent('$10,000.00');
    expect(screen.getByText('$8,000.00')).toBeInTheDocument();
  });

  it('labels the connection state in text, not colour alone', () => {
    const { rerender } = render(<Header totals={totals} status="connected" />);
    expect(screen.getByText('Live')).toBeInTheDocument();

    rerender(<Header totals={totals} status="reconnecting" />);
    expect(screen.getByText('Reconnecting')).toBeInTheDocument();

    rerender(<Header totals={totals} status="disconnected" />);
    expect(screen.getByText('Offline')).toBeInTheDocument();
  });

  it('colours the status dot per connection state', () => {
    const { rerender } = render(<Header totals={totals} status="connected" />);
    expect(screen.getByTestId('connection-dot')).toHaveStyle({ background: 'var(--color-up)' });

    rerender(<Header totals={totals} status="disconnected" />);
    expect(screen.getByTestId('connection-dot')).toHaveStyle({ background: 'var(--color-down)' });
  });

  it('flashes the total when portfolio value moves', async () => {
    const { rerender } = render(<Header totals={totals} status="connected" />);
    const richer = { ...totals, totalValue: totals.totalValue + 50 };

    rerender(<Header totals={richer} status="connected" />);
    await waitFor(() =>
      expect(screen.getByTestId('total-value').parentElement?.className).toContain('flash-up'),
    );
  });
});
