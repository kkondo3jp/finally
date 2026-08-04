import { expect, type Locator, type Page } from '@playwright/test';

export const DEFAULT_WATCHLIST = [
  'AAPL',
  'GOOGL',
  'MSFT',
  'AMZN',
  'TSLA',
  'NVDA',
  'META',
  'JPM',
  'V',
  'NFLX',
];

export interface Portfolio {
  cash_balance: number;
  positions: { ticker: string; quantity: number; avg_cost: number }[];
  positions_value: number;
  total_value: number;
  unrealized_pnl: number;
}

export async function getPortfolio(page: Page): Promise<Portfolio> {
  const res = await page.request.get('/api/portfolio');
  expect(res.ok()).toBeTruthy();
  return res.json();
}

/** The header's status pill. The dot itself carries no state, the wrapper does. */
export function connectionStatus(page: Page): Locator {
  return page.locator('[role="status"]:has([data-testid="connection-dot"])');
}

/** Parses "$10,000.00" and the signed forms "+$12.00" / "−$12.00" (U+2212). */
export function parseMoney(text: string): number {
  const cleaned = text.replace(/[$,\s]/g, '');
  const negative = cleaned.startsWith('-') || cleaned.startsWith('−');
  const value = Number(cleaned.replace(/^[+\-−]/, ''));
  if (!Number.isFinite(value)) {
    throw new Error(`Unparseable money string: ${JSON.stringify(text)}`);
  }
  return negative ? -value : value;
}

export async function totalValue(page: Page): Promise<number> {
  const text = await page.getByTestId('total-value').innerText();
  return parseMoney(text);
}

/** Waits for the terminal to have booted: watchlist rendered and a live price in. */
export async function waitForTerminal(page: Page): Promise<void> {
  await expect(connectionStatus(page)).toHaveAttribute('data-status', 'connected');
  await expect(page.getByTestId('watchlist-row-AAPL')).toBeVisible();
  await expect(page.getByTestId('price-AAPL')).not.toHaveText(/—/);
}

/** Places a market order through the trade bar and waits for the confirmation line. */
export async function trade(
  page: Page,
  ticker: string,
  quantity: number,
  side: 'buy' | 'sell',
): Promise<void> {
  await page.getByLabel('Ticker').fill(ticker);
  await page.getByLabel('Quantity').fill(String(quantity));
  await page.getByRole('button', { name: side === 'buy' ? 'Buy' : 'Sell', exact: true }).click();

  const verb = side === 'buy' ? 'Bought' : 'Sold';
  await expect(page.locator('p[role="status"]')).toContainText(
    new RegExp(`${verb} .*${ticker}`, 'i'),
  );
}

/** Sends a chat message and waits for the assistant's reply bubble to land. */
export async function chat(page: Page, message: string): Promise<Locator> {
  const before = await page.getByTestId('chat-assistant').count();
  await page.getByLabel('Message the assistant').fill(message);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByTestId('chat-assistant')).toHaveCount(before + 1);
  return page.getByTestId('chat-assistant').nth(before);
}
