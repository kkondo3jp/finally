# E2E tests

Playwright suite covering PLAN.md §12. The app is single-user against one SQLite
file, so the suite runs serially and spec files are numbered — `01-fresh-start`
asserts an exact $10,000 book and only holds on a fresh database.

## With Docker (intended path)

```bash
docker compose -f test/docker-compose.test.yml up --build --abort-on-container-exit
docker compose -f test/docker-compose.test.yml down -v
```

The app container gets a tmpfs `/app/db`, so every run starts clean.

## Against local dev processes

```bash
# 1. Build the frontend into the backend's static mount (single origin, one port)
cd frontend && npm run build && cp -r out/* ../backend/static/

# 2. Start the server on a throwaway database
cd ../backend
FINALLY_DB_PATH="$PWD/../db/e2e_test.db" LLM_MOCK=true \
  uv run uvicorn app.main:app --host 127.0.0.1 --port 8000

# 3. Run the suite (delete db/e2e_test.db first for a clean run)
cd ../test && npm install && npx playwright install --with-deps chromium
npx playwright test
```

Override the target with `FINALLY_BASE_URL`. `LLM_MOCK=true` is required — the
chat specs assert the deterministic keyword responses.

`07-regressions.spec.ts` covers bugs this suite caught during integration, so
they stay fixed.
