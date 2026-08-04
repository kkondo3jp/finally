import { expect, test } from '@playwright/test';
import { waitForTerminal } from './helpers';

const NEW_TICKER = 'PYPL';

// Serial: the remove test consumes the ticker the add test created.
test.describe.serial('watchlist', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);
  });

  test('adds a ticker and starts streaming it', async ({ page }) => {
    await page.getByLabel('Add symbol to watchlist').fill(NEW_TICKER);
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    const row = page.getByTestId(`watchlist-row-${NEW_TICKER}`);
    await expect(row).toBeVisible();

    // A newly added symbol has no cached price until the simulator ticks it.
    await expect(page.getByTestId(`price-${NEW_TICKER}`)).not.toHaveText(/—/, {
      timeout: 20_000,
    });

    const watchlist = await (await page.request.get('/api/watchlist')).json();
    expect(watchlist.watchlist.map((e: { ticker: string }) => e.ticker)).toContain(NEW_TICKER);
  });

  test('removes a ticker', async ({ page }) => {
    const row = page.getByTestId(`watchlist-row-${NEW_TICKER}`);
    await expect(row).toBeVisible();

    await row.hover();
    await row.getByRole('button', { name: `Remove ${NEW_TICKER} from watchlist` }).click();

    await expect(row).toHaveCount(0);

    const watchlist = await (await page.request.get('/api/watchlist')).json();
    expect(watchlist.watchlist.map((e: { ticker: string }) => e.ticker)).not.toContain(NEW_TICKER);
  });

  test('selects a ticker into the main chart', async ({ page }) => {
    await page.getByTestId('watchlist-row-NVDA').click();
    await expect(page.getByTestId('watchlist-row-NVDA')).toHaveAttribute('data-selected', 'true');
    await expect(page.getByLabel('Ticker')).toHaveValue('NVDA');
  });

  test('rejects an invalid symbol without breaking the terminal', async ({ page }) => {
    await page.getByLabel('Add symbol to watchlist').fill('!!');
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    // Next.js ships its own role="alert" route announcer, so filter by text.
    await expect(page.getByRole('alert').filter({ hasText: /Invalid ticker/ })).toBeVisible();
    await expect(page.getByTestId('watchlist-row-AAPL')).toBeVisible();
  });
});
