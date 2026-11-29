# ADR 0014: A React dashboard with types generated from the APIs, behind a same-origin proxy

- Status: Accepted
- Date: 2026-11-28

## Context

Settle needs a UI for the flows a person runs: create accounts and deposit, send money, look up
a transfer, work the risk review queue, and replay dead webhook deliveries. The UI talks to two
APIs (payments-api and webhook-service) that change as the backend grows. Sending money from a
browser is exactly where double submission happens: double-clicks, impatient retries, and
requests that time out after the server already moved the money.

## Decision

- **Vite, React and TypeScript, with TanStack Query** for server state (caching, refetching
  after a write, cursor pagination of the ledger with `useInfiniteQuery`). No global state
  library: the only client state is the API keys and the remembered account IDs.
- **Types generated from the services' OpenAPI specs.** `scripts/export-openapi.sh` writes each
  FastAPI app's spec to `dashboard/openapi/`, `openapi-typescript` turns them into
  `src/api/*.d.ts`, and `openapi-fetch` makes every call typed by path, parameters and
  response. CI regenerates both and fails on any diff, so a backend change that breaks the
  dashboard shows up as a type error in the same pull request.
- **One idempotency key per submission.** The send-money and deposit forms create a key with
  `crypto.randomUUID()` when the user submits, and keep it while the request might not have
  finished (network error, 409 in progress, 429, 5xx). Retrying sends the same key, so the
  server replays its stored answer instead of moving money again. A final answer (2xx, or a
  business rule such as insufficient funds) ends the submission. A synchronous guard blocks a
  second click while a request is in flight, and the amount is cleared after success, so a late
  click cannot send the same transfer again.
- **Same-origin proxy instead of CORS.** The browser calls `/api/payments/*` and
  `/api/webhooks/*` on the dashboard's own origin. Vite's dev and preview servers proxy them in
  development; in the container, nginx serves the built files and proxies the same paths. The
  APIs need no CORS configuration, and no API URL is baked into the build.
- **nginx resolves the API hostnames at request time** (`resolver` with a 10-second TTL), so a
  restarted API container with a new IP is found without restarting nginx.
- **Keys live in the browser's local storage**, entered on the Settings page. The dashboard is
  an operator tool for a local stack, not a customer login.
- **Tests:** Vitest and React Testing Library with `fetch` stubbed for component behaviour
  (double-click, retry with the same key, held for review, admin actions, ledger paging), and
  one Playwright test of the send-money flow in a real browser against the real services,
  which also runs in CI.

## Alternatives

- **Hand-written API types:** less tooling, but they drift silently from the backend.
- **Generate a key per request instead of per submission:** simpler, but a retry after a
  timeout would then be a second transfer, which is the bug idempotency keys exist to prevent.
- **Disable the button with mutation state only:** `isPending` updates after a re-render, and
  the first test of a double-click sent two requests. The synchronous guard closes that gap.
- **CORS on each API:** works, but every API has to list allowed origins, and the browser
  needs to know where each API lives.
- **A backend-for-frontend with a session login:** the right design for real users. It keeps
  keys out of the browser and allows per-user permissions. It is out of scope for an operator
  tool on a local stack.
- **Next.js:** server rendering adds nothing to an authenticated internal tool, and a static
  build is simpler to serve and cache.

## Consequences

The dashboard is a static build (about 100 kB gzipped JavaScript) in an 82 MB nginx image that
runs as non-root with a read-only root filesystem on Kubernetes. Any API key in local storage can
be read by script running on the page, which the Content-Security-Policy limits to the
dashboard's own files; real users would need the backend-for-frontend above. The API has no
"list accounts" endpoint (accounts are not scoped to an API client, so a list would expose
everyone's), so the dashboard remembers the accounts it created or looked up.
