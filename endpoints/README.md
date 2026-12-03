# endpoints/ — the API design

| File | What it is |
| --- | --- |
| `ENDPOINTS.md` | Every API call for every page (10 pages): method, path, cache class, what it returns, which database index it uses, and the "not breaking" protections |

## How to use it in development

1. Build page by page in this order: app shell and sidebar → register → lead detail → upload → draft queue → follow-ups → review → activity log → chat → settings.
2. For each endpoint create one Next.js route handler under `app/api/v1/...`. Every handler must export `dynamic = 'force-dynamic'` and set its own `Cache-Control` (the table of cache classes N / R / S / L explains which).
3. Run each write as one transaction that starts with `select set_config('app.user_id', '<id>', true)` (see `schema/README.md`).
4. Add a test that checks the `Cache-Control` header on every route, and a test for `If-Match` (412) and `Idempotency-Key` behaviour.
5. Hold the first build to the speed targets in the last section, and measure them (they are targets, not measurements).

## Honest status
**Nothing here is built.** It is a design checked twice against current Vercel and Next.js documentation. Items still undecided or missing in the database are listed in the "What is not tested yet" section of `ENDPOINTS.md`.
