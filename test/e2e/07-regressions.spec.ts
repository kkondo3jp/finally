import { expect, test } from '@playwright/test';
import { trade, waitForTerminal } from './helpers';

/** Bugs this suite caught during integration, kept as permanent coverage. */
test.describe.serial('regressions', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);
  });

  test('a position stays sellable after its ticker leaves the watchlist', async ({ page }) => {
    await page.getByLabel('Ticker').fill('GOOGL');
    await page.getByLabel('Quantity').fill('1');
    await page.getByRole('button', { name: 'Buy', exact: true }).click();
    await expect(page.getByTestId('position-GOOGL')).toBeVisible();

    const row = page.getByTestId('watchlist-row-GOOGL');
    await row.hover();
    await row.getByRole('button', { name: 'Remove GOOGL from watchlist' }).click();
    await expect(row).toHaveCount(0);

    // Dropping the ticker used to evict the price cache entry execute_trade needs,
    // which both froze the P&L and blocked the only exit from the position.
    await expect
      .poll(async () => {
        const { positions } = await (await page.request.get('/api/portfolio')).json();
        return positions.find((p: { ticker: string }) => p.ticker === 'GOOGL')?.current_price;
      })
      .toBeGreaterThan(0);

    // Sell through the trade bar, the path that used to 400 with "No live price".
    await trade(page, 'GOOGL', 1, 'sell');
    await expect(page.getByTestId('position-GOOGL')).toHaveCount(0);
  });

  test('the closed, unwatched ticker leaves no ghost row behind', async ({ page }) => {
    const { watchlist } = await (await page.request.get('/api/watchlist')).json();
    expect(watchlist.map((e: { ticker: string }) => e.ticker)).not.toContain('GOOGL');

    await expect(page.getByTestId('watchlist-row-GOOGL')).toHaveCount(0);
    await expect(page.getByTestId('position-GOOGL')).toHaveCount(0);
    await expect(page.getByTestId('heat-GOOGL')).toHaveCount(0);
  });

  test('every canned chat prompt that reads like an action performs one', async ({ page }) => {
    // The prompts are wired to the LLM_MOCK keyword scheme, so their exact wording
    // is load-bearing. Read them off the panel rather than restating them here.
    const prompts = page.getByRole('button').filter({ hasText: /^(Buy|Sell|Watch|Unwatch) / });
    const count = await prompts.count();
    expect(count).toBeGreaterThan(0);

    for (let i = 0; i < count; i++) {
      await page.reload();
      await waitForTerminal(page);

      const button = page.getByRole('button').filter({ hasText: /^(Buy|Sell|Watch|Unwatch) / }).nth(i);
      const label = (await button.innerText()).trim();
      await button.click();

      const reply = page.getByTestId('chat-assistant').first();
      await expect(reply, `canned prompt "${label}" produced no action`).toContainText(
        /✓\s*(BUY|SELL|ADDED|REMOVED)/,
      );
    }
  });

  test('cleans up positions opened by this spec', async ({ page }) => {
    const portfolio = await (await page.request.get('/api/portfolio')).json();
    for (const position of portfolio.positions) {
      const res = await page.request.post('/api/portfolio/trade', {
        data: { ticker: position.ticker, quantity: position.quantity, side: 'sell' },
      });
      expect(res.status(), await res.text()).toBe(200);
    }

    await page.reload();
    await expect(page.getByText('No open positions.')).toBeVisible();
  });
});
