import { expect, test } from '@playwright/test';
import { getPortfolio, trade, waitForTerminal } from './helpers';

// Serial: each test builds on the position the previous one left behind.
test.describe.serial('trading', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);
  });

  test('buying opens a position and debits cash', async ({ page }) => {
    const before = await getPortfolio(page);
    expect(before.positions.find((p) => p.ticker === 'AAPL')).toBeUndefined();

    await trade(page, 'AAPL', 4, 'buy');

    const row = page.getByTestId('position-AAPL');
    await expect(row).toBeVisible();
    await expect(row).toContainText('AAPL');

    const after = await getPortfolio(page);
    const position = after.positions.find((p) => p.ticker === 'AAPL');
    expect(position).toBeDefined();
    expect(position!.quantity).toBe(4);

    const spent = position!.quantity * position!.avg_cost;
    expect(after.cash_balance).toBeCloseTo(before.cash_balance - spent, 1);
    expect(after.cash_balance).toBeLessThan(before.cash_balance);

    // The header is driven by live prices, so assert the band rather than a value.
    const header = await page.getByTestId('total-value').innerText();
    expect(header).toMatch(/^\$[\d,]+\.\d{2}$/);
  });

  test('partial sell reduces the position and credits cash', async ({ page }) => {
    const before = await getPortfolio(page);
    expect(before.positions.find((p) => p.ticker === 'AAPL')?.quantity).toBe(4);

    await trade(page, 'AAPL', 1, 'sell');

    await expect(page.getByTestId('position-AAPL')).toBeVisible();

    const after = await getPortfolio(page);
    expect(after.positions.find((p) => p.ticker === 'AAPL')!.quantity).toBe(3);
    expect(after.cash_balance).toBeGreaterThan(before.cash_balance);
  });

  test('selling the full position removes the row', async ({ page }) => {
    await trade(page, 'AAPL', 3, 'sell');

    await expect(page.getByTestId('position-AAPL')).toHaveCount(0);
    await expect(page.getByText('No open positions.')).toBeVisible();

    const after = await getPortfolio(page);
    expect(after.positions.find((p) => p.ticker === 'AAPL')).toBeUndefined();
  });

  test('supports fractional shares', async ({ page }) => {
    await trade(page, 'JPM', 2.5, 'buy');

    await expect(page.getByTestId('position-JPM')).toContainText('2.5');

    const after = await getPortfolio(page);
    expect(after.positions.find((p) => p.ticker === 'JPM')!.quantity).toBeCloseTo(2.5, 6);

    await trade(page, 'JPM', 2.5, 'sell');
    await expect(page.getByTestId('position-JPM')).toHaveCount(0);
  });

  test('rejects a buy that exceeds available cash', async ({ page }) => {
    // NVDA seeds at $800, so 1,000 shares is far beyond the $10k book.
    await page.getByLabel('Ticker').fill('NVDA');
    await page.getByLabel('Quantity').fill('1000');
    await page.getByRole('button', { name: 'Buy', exact: true }).click();

    await expect(page.locator('p[role="status"]')).toContainText(/insufficient funds/i);
    await expect(page.getByTestId('position-NVDA')).toHaveCount(0);
  });

  test('rejects a sell of shares not held', async ({ page }) => {
    await page.getByLabel('Ticker').fill('META');
    await page.getByLabel('Quantity').fill('5');
    await page.getByRole('button', { name: 'Sell', exact: true }).click();

    await expect(page.locator('p[role="status"]')).toContainText(/insufficient shares/i);
  });
});
