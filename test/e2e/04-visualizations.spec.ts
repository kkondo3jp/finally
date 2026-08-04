import { expect, test } from '@playwright/test';
import { trade, waitForTerminal } from './helpers';

test.describe.serial('portfolio visualizations', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);
  });

  test('heatmap renders a cell per position', async ({ page }) => {
    await expect(page.getByText('No positions yet.')).toBeVisible();

    await trade(page, 'MSFT', 3, 'buy');
    await trade(page, 'V', 5, 'buy');

    await expect(page.getByTestId('heat-MSFT')).toBeVisible();
    await expect(page.getByTestId('heat-V')).toBeVisible();

    // Cells are sized by market value, so each must have a non-zero rect.
    for (const ticker of ['MSFT', 'V']) {
      const rect = page.getByTestId(`heat-${ticker}`).locator('rect');
      expect(Number(await rect.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(await rect.getAttribute('height'))).toBeGreaterThan(0);
      await expect(rect).toHaveAttribute('fill', /.+/);
    }
  });

  test('P&L chart plots points once a snapshot exists', async ({ page }) => {
    // A snapshot is written on every trade, so history is already non-empty here.
    const history = await (await page.request.get('/api/portfolio/history')).json();
    expect(history.snapshots.length).toBeGreaterThan(0);

    const chart = page.getByRole('img', { name: /Portfolio value over time/ });
    await expect(chart).toBeVisible();
    await expect(page.getByText('Building history')).toHaveCount(0);

    const line = chart.locator('path').nth(1);
    const d = await line.getAttribute('d');
    expect(d).toBeTruthy();
    expect(d!.split('L').length).toBeGreaterThanOrEqual(2);
  });

  test('positions table shows cost, price and P&L per position', async ({ page }) => {
    const row = page.getByTestId('position-MSFT');
    await expect(row).toBeVisible();
    // Sym, Qty, Avg cost, Last, Value, Unreal P&L, Chg
    await expect(row.locator('td')).toHaveCount(7);
    await expect(row.locator('td').nth(1)).toHaveText('3');
    await expect(row.locator('td').nth(5)).toHaveText(/[+−]\$[\d,]+\.\d{2}/);
    await expect(row.locator('td').nth(6)).toHaveText(/[+−]\d+\.\d{2}%/);
  });

  test('main chart follows the selected ticker', async ({ page }) => {
    await page.getByTestId('watchlist-row-TSLA').click();
    await expect(page.getByRole('img', { name: /^TSLA price since page load/ })).toBeVisible({
      timeout: 20_000,
    });
  });

  test('cleans up the positions opened by this spec', async ({ page }) => {
    await trade(page, 'MSFT', 3, 'sell');
    await trade(page, 'V', 5, 'sell');
    await expect(page.getByText('No open positions.')).toBeVisible();
  });
});
