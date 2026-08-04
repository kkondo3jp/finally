import { expect, test } from '@playwright/test';
import { connectionStatus, waitForTerminal } from './helpers';

test.describe('SSE resilience', () => {
  test('reports a connected stream on a healthy load', async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);

    await expect(connectionStatus(page)).toHaveAttribute('data-status', 'connected');
    await expect(connectionStatus(page)).toContainText('Live');
    await expect(page.getByTestId('connection-dot')).toHaveClass(/pulse-dot/);
  });

  test('does not report connected when the stream is unreachable', async ({ page }) => {
    await page.route('**/api/stream/prices', (route) => route.abort('failed'));

    await page.goto('/');
    await expect(page.getByTestId('watchlist-row-AAPL')).toBeVisible();

    // REST still works, so the terminal renders — only the stream is down.
    await expect(connectionStatus(page)).not.toHaveAttribute('data-status', 'connected');
    await expect(connectionStatus(page)).toContainText(/Reconnecting|Offline/);
  });

  test('reconnects on its own once the stream is reachable again', async ({ page }) => {
    // context.setOffline() leaves an already-open SSE socket alive, so the drop is
    // staged at connect time: EventSource retries every second per the server's
    // `retry: 1000` directive, and must recover unaided when the route reopens.
    let blocked = true;
    await page.route('**/api/stream/prices', (route) =>
      blocked ? route.abort('failed') : route.continue(),
    );

    await page.goto('/');
    await expect(page.getByTestId('watchlist-row-AAPL')).toBeVisible();
    await expect(connectionStatus(page)).not.toHaveAttribute('data-status', 'connected');

    blocked = false;

    await expect(connectionStatus(page)).toHaveAttribute('data-status', 'connected', {
      timeout: 30_000,
    });

    // And prices must resume, not just the indicator.
    const cell = page.getByTestId('price-TSLA');
    await expect(cell).not.toHaveText(/—/, { timeout: 20_000 });
    const first = await cell.innerText();
    await expect(cell).not.toHaveText(first, { timeout: 20_000 });
  });

  test('survives a page reload with the stream reattaching', async ({ page }) => {
    await page.goto('/');
    await waitForTerminal(page);
    await page.reload();
    await waitForTerminal(page);

    await expect(connectionStatus(page)).toHaveAttribute('data-status', 'connected');
  });
});
