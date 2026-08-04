import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Watchlist } from '@/components/Watchlist';
import type { PriceMap } from '@/lib/types';
import type { Point } from '@/lib/series';

function setup(overrides: Partial<Parameters<typeof Watchlist>[0]> = {}) {
  const props = {
    tickers: ['AAPL', 'GOOGL'],
    prices: { AAPL: { ticker: 'AAPL', price: 190.5 } } as PriceMap,
    series: {} as Record<string, Point[]>,
    selected: 'AAPL',
    onSelect: vi.fn(),
    onAdd: vi.fn().mockResolvedValue(undefined),
    onRemove: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return { props, ...render(<Watchlist {...props} />) };
}

describe('Watchlist', () => {
  it('renders a row per ticker with its streamed price', () => {
    setup();
    expect(screen.getByText('AAPL')).toBeInTheDocument();
    expect(screen.getByTestId('price-AAPL')).toHaveTextContent('190.50');
  });

  it('marks the row with no price yet instead of showing a stale number', () => {
    setup();
    expect(screen.getByTestId('price-GOOGL')).toHaveTextContent('—');
  });

  it('flashes green when the price ticks up and red when it ticks down', async () => {
    const { props, rerender } = setup();

    expect(screen.getByTestId('price-AAPL').className).not.toContain('flash');

    rerender(<Watchlist {...props} prices={{ AAPL: { ticker: 'AAPL', price: 191 } }} />);
    await waitFor(() => expect(screen.getByTestId('price-AAPL').className).toContain('flash-up'));

    rerender(<Watchlist {...props} prices={{ AAPL: { ticker: 'AAPL', price: 188 } }} />);
    await waitFor(() => expect(screen.getByTestId('price-AAPL').className).toContain('flash-down'));
  });

  it('does not flash when the price is unchanged', async () => {
    const { props, rerender } = setup();
    rerender(<Watchlist {...props} prices={{ AAPL: { ticker: 'AAPL', price: 190.5 } }} />);
    await Promise.resolve();
    expect(screen.getByTestId('price-AAPL').className).not.toContain('flash');
  });

  it('selects a ticker when its row is clicked', async () => {
    const { props } = setup();
    await userEvent.click(screen.getByTestId('watchlist-row-GOOGL'));
    expect(props.onSelect).toHaveBeenCalledWith('GOOGL');
  });

  it('adds a ticker, uppercasing the input, and clears the field', async () => {
    const { props } = setup();
    const input = screen.getByLabelText('Add symbol to watchlist');

    await userEvent.type(input, 'pypl');
    expect(input).toHaveValue('PYPL');

    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(props.onAdd).toHaveBeenCalledWith('PYPL'));
    await waitFor(() => expect(input).toHaveValue(''));
  });

  it('surfaces the reason an add was rejected', async () => {
    const onAdd = vi.fn().mockRejectedValue(new Error('Unknown ticker ZZZZ'));
    setup({ onAdd });

    await userEvent.type(screen.getByLabelText('Add symbol to watchlist'), 'ZZZZ');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Unknown ticker ZZZZ');
  });

  it('removes a ticker without also selecting it', async () => {
    const { props } = setup();
    await userEvent.click(screen.getByLabelText('Remove GOOGL from watchlist'));

    expect(props.onRemove).toHaveBeenCalledWith('GOOGL');
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  it('invites the user to act when the watchlist is empty', () => {
    setup({ tickers: [] });
    expect(screen.getByText(/No symbols yet/i)).toBeInTheDocument();
  });
});
