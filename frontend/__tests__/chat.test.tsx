import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChatPanel } from '@/components/ChatPanel';

function mockChat(body: unknown, ok = true, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status,
    text: async () => JSON.stringify(body),
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('ChatPanel', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('offers starter prompts before any conversation exists', () => {
    render(<ChatPanel open onToggle={vi.fn()} onActed={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'How is my portfolio doing?' })).toBeInTheDocument();
  });

  // Mirrors backend/app/llm/mock.py — the one-click demo path runs with LLM_MOCK=true,
  // so a prompt that parses to no action makes the assistant look broken.
  const MOCK_TRADE = /\b(buy|sell)\s+(\d+(?:\.\d+)?)\s+([a-z]{1,5})\b/i;
  const MOCK_WATCHLIST = /\b(unwatch|watch)\s+([a-z]{1,5})\b/i;

  it('ships a starter prompt the mock backend parses as a trade', () => {
    render(<ChatPanel open onToggle={vi.fn()} onActed={vi.fn()} />);
    const labels = screen.getAllByRole('button').map((b) => b.textContent ?? '');

    expect(labels.some((l) => MOCK_TRADE.test(l))).toBe(true);
    // "Buy 5 shares of NVDA" is the regression: it parses to no trade.
    expect(MOCK_TRADE.test('Buy 5 shares of NVDA')).toBe(false);
  });

  it('ships a starter prompt the mock backend parses as a watchlist add', () => {
    render(<ChatPanel open onToggle={vi.fn()} onActed={vi.fn()} />);
    const labels = screen.getAllByRole('button').map((b) => b.textContent ?? '');

    expect(labels.some((l) => MOCK_WATCHLIST.test(l))).toBe(true);
    // "Add PYPL to my watchlist" is the regression: "watchlist" has no space after "watch".
    expect(MOCK_WATCHLIST.test('Add PYPL to my watchlist')).toBe(false);
  });

  it('sends a starter prompt verbatim when clicked', async () => {
    const fetchMock = mockChat({ message: '[mock] Executing BUY 5 NVDA.' });
    render(<ChatPanel open onToggle={vi.fn()} onActed={vi.fn()} />);

    const prompt = screen.getAllByRole('button').find((b) => MOCK_TRADE.test(b.textContent ?? ''))!;
    const label = prompt.textContent!;
    await userEvent.click(prompt);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ message: label });
  });

  it('posts the message to /api/chat and renders the reply', async () => {
    const fetchMock = mockChat({ message: 'You are up 4.2% today.' });
    render(<ChatPanel open onToggle={vi.fn()} onActed={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Message the assistant'), 'how am I doing?');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/chat');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ message: 'how am I doing?' });

    expect(await screen.findByText('You are up 4.2% today.')).toBeInTheDocument();
    expect(screen.getByTestId('chat-user')).toHaveTextContent('how am I doing?');
  });

  it('shows a loading indicator while the assistant is thinking', async () => {
    let release: (v: unknown) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn().mockReturnValue(
        new Promise((resolve) => {
          release = resolve;
        }),
      ),
    );

    render(<ChatPanel open onToggle={vi.fn()} onActed={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Message the assistant'), 'hi');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Thinking…')).toBeInTheDocument();

    release({ ok: true, status: 200, text: async () => JSON.stringify({ message: 'Hello.' }) });
    await waitFor(() => expect(screen.queryByText('Thinking…')).not.toBeInTheDocument());
  });

  it('renders executed trades and watchlist changes as inline confirmations', async () => {
    mockChat({
      message: 'Bought the dip.',
      trades: [{ ticker: 'nvda', side: 'buy', quantity: 5 }],
      watchlist_changes: [{ ticker: 'pypl', action: 'add' }],
    });
    const onActed = vi.fn();
    render(<ChatPanel open onToggle={vi.fn()} onActed={onActed} />);

    await userEvent.type(screen.getByLabelText('Message the assistant'), 'buy nvda');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Bought the dip.')).toBeInTheDocument();
    expect(screen.getByText('BUY')).toBeInTheDocument();
    expect(screen.getByText(/5 NVDA/)).toBeInTheDocument();
    expect(screen.getByText('ADDED')).toBeInTheDocument();
    expect(screen.getByText(/PYPL/)).toBeInTheDocument();

    // Executed actions must refresh the portfolio and watchlist panels.
    await waitFor(() => expect(onActed).toHaveBeenCalled());
  });

  it('shows why a trade the assistant attempted did not fill', async () => {
    mockChat({
      message: 'That would overdraw your cash.',
      trades: [{ ticker: 'TSLA', side: 'buy', quantity: 100, error: 'Insufficient cash' }],
    });
    render(<ChatPanel open onToggle={vi.fn()} onActed={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Message the assistant'), 'buy 100 tsla');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText(/Insufficient cash/)).toBeInTheDocument();
  });

  it('reports a backend failure in the transcript instead of failing silently', async () => {
    mockChat({ detail: 'LLM provider unavailable' }, false, 503);
    render(<ChatPanel open onToggle={vi.fn()} onActed={vi.fn()} />);

    await userEvent.type(screen.getByLabelText('Message the assistant'), 'hello');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('LLM provider unavailable')).toBeInTheDocument();
  });

  it('does not refresh the portfolio when the reply carried no actions', async () => {
    mockChat({ message: 'Nothing to do.' });
    const onActed = vi.fn();
    render(<ChatPanel open onToggle={vi.fn()} onActed={onActed} />);

    await userEvent.type(screen.getByLabelText('Message the assistant'), 'hi');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    await screen.findByText('Nothing to do.');
    expect(onActed).not.toHaveBeenCalled();
  });

  it('collapses to a rail that can reopen the panel', async () => {
    const onToggle = vi.fn();
    render(<ChatPanel open={false} onToggle={onToggle} onActed={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Open AI assistant' }));
    expect(onToggle).toHaveBeenCalled();
  });
});
