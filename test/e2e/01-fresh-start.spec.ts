import { expect, test } from '@playwright/test';
import { DEFAULT_WATCHLIST, connectionStatus, totalValue, waitForTerminal } from './helpers';

test.describe('fresh start', () => {
  test('shows the default watchlist, $10,000, and a live stream', async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);

    for (const ticker of DEFAULT_WATCHLIST) {
      await expect(page.getByTestId(`watchlist-row-${ticker}`)).toBeVisible();
    }
    await expect(page.locator('[data-testid^="watchlist-row-"]')).toHaveCount(
      DEFAULT_WATCHLIST.length,
    );

    expect(await totalValue(page)).toBe(10000);
    await expect(page.getByTestId('connection-dot')).toBeVisible();
    await expect(connectionStatus(page)).toHaveAttribute('data-status', 'connected');

    await expect(page.getByText('No open positions.')).toBeVisible();
  });

  test('streams price updates after load', async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);

    // TSLA carries the highest simulator volatility, so it reprices fastest.
    const cell = page.getByTestId('price-TSLA');
    const first = await cell.innerText();
    await expect(cell).not.toHaveText(first, { timeout: 20_000 });
  });

  test('flashes a price cell green or red on a tick', async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);

    await expect(page.locator('.flash-up, .flash-down').first()).toBeAttached({
      timeout: 20_000,
    });
  });

  test('accumulates a sparkline from the stream', async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);

    const row = page.getByTestId('watchlist-row-AAPL');
    await expect(row.locator('svg').first()).toBeVisible({ timeout: 20_000 });
    await expect(row.getByTestId('sparkline-empty')).toHaveCount(0, { timeout: 20_000 });
  });
});
