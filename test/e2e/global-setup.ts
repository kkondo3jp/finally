import { request, type FullConfig } from '@playwright/test';

/**
 * Waits for the server and fails loudly if the book is not pristine — the
 * fresh-start spec asserts an exact $10,000, which only holds on a new database.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL =
    (config.projects[0]?.use?.baseURL as string | undefined) ??
    process.env.FINALLY_BASE_URL ??
    'http://127.0.0.1:8000';

  const api = await request.newContext({ baseURL });

  let health: { status?: string; tickers_tracked?: number } | null = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const res = await api.get('/api/health');
      if (res.ok()) {
        health = await res.json();
        if ((health?.tickers_tracked ?? 0) > 0) break;
      }
    } catch {
      // Server still booting.
    }
    await new Promise((r) => setTimeout(r, 1000));
  }

  if (!health) {
    throw new Error(
      `FinAlly is not reachable at ${baseURL}. Start it first (see test/README.md).`,
    );
  }

  const portfolio = await (await api.get('/api/portfolio')).json();
  if (portfolio.cash_balance !== 10000 || portfolio.positions.length > 0) {
    throw new Error(
      `Expected a pristine book ($10,000 cash, no positions) but found ` +
        `$${portfolio.cash_balance} and ${portfolio.positions.length} position(s). ` +
        `Delete the database file (e.g. db/e2e_test.db) and restart the server.`,
    );
  }

  await api.dispose();
}
