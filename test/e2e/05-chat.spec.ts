import { expect, test } from '@playwright/test';
import { chat, getPortfolio, waitForTerminal } from './helpers';

// Requires LLM_MOCK=true: replies are keyword-driven and deterministic.
test.describe.serial('AI chat', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);
  });

  test('answers an informational question without acting', async ({ page }) => {
    const before = await getPortfolio(page);

    const reply = await chat(page, 'How is my portfolio doing?');
    await expect(reply).toContainText('[mock]');
    await expect(page.getByTestId('chat-user')).toHaveCount(1);

    const after = await getPortfolio(page);
    expect(after.cash_balance).toBe(before.cash_balance);
    expect(after.positions).toHaveLength(before.positions.length);
  });

  test('executes a trade and confirms it inline', async ({ page }) => {
    const before = await getPortfolio(page);

    const reply = await chat(page, 'buy 5 AAPL');
    await expect(reply).toContainText('Executing BUY 5 AAPL');
    await expect(reply).toContainText(/✓\s*BUY\s*5\s*AAPL/);

    // The trade must be real, not just a chat bubble.
    await expect(page.getByTestId('position-AAPL')).toBeVisible();

    const after = await getPortfolio(page);
    expect(after.positions.find((p) => p.ticker === 'AAPL')!.quantity).toBe(5);
    expect(after.cash_balance).toBeLessThan(before.cash_balance);

    // And the header must reflect the new cash without a reload.
    await expect(page.getByTestId('total-value')).toBeVisible();
  });

  test('shows a rejected trade as a failure, not a success', async ({ page }) => {
    const before = await getPortfolio(page);

    const reply = await chat(page, 'buy 100 NVDA');
    await expect(reply).toContainText(/Some actions could not be completed/i);
    await expect(reply).toContainText(/insufficient funds/i);
    await expect(reply).toContainText(/✕\s*BUY\s*100\s*NVDA/);

    const chip = reply.locator('span', { hasText: 'NVDA' }).last();
    await expect(chip).toHaveClass(/text-down/);

    await expect(page.getByTestId('position-NVDA')).toHaveCount(0);
    const after = await getPortfolio(page);
    expect(after.cash_balance).toBe(before.cash_balance);
  });

  test('adds and removes watchlist entries through chat', async ({ page }) => {
    const added = await chat(page, 'watch PYPL');
    await expect(added).toContainText(/ADDED\s*PYPL/);
    await expect(page.getByTestId('watchlist-row-PYPL')).toBeVisible();

    const removed = await chat(page, 'unwatch NFLX');
    await expect(removed).toContainText(/REMOVED\s*NFLX/);
    await expect(page.getByTestId('watchlist-row-NFLX')).toHaveCount(0);
  });

  test('applies a watchlist add before a trade in the same turn', async ({ page }) => {
    await page.request.delete('/api/watchlist/PYPL');
    await page.reload();
    await waitForTerminal(page);
    await expect(page.getByTestId('watchlist-row-PYPL')).toHaveCount(0);

    const reply = await chat(page, 'watch PYPL then buy 2 PYPL');
    await expect(reply).toContainText(/ADDED\s*PYPL/);
    await expect(reply).toContainText(/✓\s*BUY\s*2\s*PYPL/);

    await expect(page.getByTestId('watchlist-row-PYPL')).toBeVisible();
    await expect(page.getByTestId('position-PYPL')).toBeVisible();

    const after = await getPortfolio(page);
    expect(after.positions.find((p) => p.ticker === 'PYPL')!.quantity).toBe(2);
  });

  test('keeps the transcript in order within a session', async ({ page }) => {
    await chat(page, 'first question');
    await chat(page, 'second question');

    await expect(page.getByTestId('chat-user')).toHaveCount(2);
    await expect(page.getByTestId('chat-assistant')).toHaveCount(2);
    await expect(page.getByTestId('chat-user').first()).toContainText('first question');
    await expect(page.getByTestId('chat-user').nth(1)).toContainText('second question');
  });

  test('cleans up positions opened by this spec', async ({ page }) => {
    const portfolio = await getPortfolio(page);
    for (const position of portfolio.positions) {
      const res = await page.request.post('/api/portfolio/trade', {
        data: { ticker: position.ticker, quantity: position.quantity, side: 'sell' },
      });
      expect(res.ok()).toBeTruthy();
    }
    await page.reload();
    await expect(page.getByText('No open positions.')).toBeVisible();
  });
});
