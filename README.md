# Settle

[![CI](https://github.com/DharmPatel02/settle/actions/workflows/ci.yml/badge.svg)](https://github.com/DharmPatel02/settle/actions/workflows/ci.yml)

Settle is a payments and wallet system built with FastAPI, PostgreSQL and Kafka. It moves money
through an append-only, double-entry ledger with idempotent transfer requests. Every transfer is
scored by a fraud-risk model before money moves. Transfer events reach merchants as signed
webhooks with retries and a dead-letter queue. It ships with metrics, traces, alerts, load and
chaos tests, Kubernetes manifests, and a React dashboard.

![Send money: a large transfer held for manual review by the risk model](docs/images/dashboard-send-money.png)

## Architecture

```mermaid
flowchart LR
  UI["dashboard<br/>React + TypeScript"] -->|"/api/payments"| API["payments-api<br/>FastAPI"]
  UI -->|"/api/webhooks"| WHAPI["webhook-service<br/>admin API"]
  API -->|"score before locking<br/>150 ms timeout, circuit breaker"| RISK["risk-service<br/>scikit-learn"]
  API -->|"transfer + ledger entries + outbox row<br/>in one transaction"| PG[("PostgreSQL<br/>ledger, outbox")]
  API -->|"token bucket"| REDIS[("Redis")]
  RELAY["outbox relay"] -->|"FOR UPDATE SKIP LOCKED"| PG
  RELAY -->|"key = account id"| KAFKA[["Kafka<br/>transfers.events"]]
  KAFKA --> CONSUMER["webhook consumer<br/>dedupe by event id"]
  CONSUMER --> WHDB[("PostgreSQL<br/>settle_webhooks")]
  WORKER["delivery worker"] --> WHDB
  WORKER -->|"HMAC-signed POST<br/>backoff + jitter, DLQ"| MERCHANT["merchant<br/>(mock-merchant)"]
  WHAPI --> WHDB
  RECON["reconciliation"] -->|"ledger invariant"| PG
```

| Component | What it does |
|---|---|
| [`services/payments-api`](services/payments-api) | Accounts, deposits, transfers, ledger, idempotency, rate limiting, review queue; also runs the outbox relay and reconciliation |
| [`services/webhook-service`](services/webhook-service) | Kafka consumer, signed webhook delivery with retries, DLQ admin API |
| [`services/risk-service`](services/risk-service) | Fraud scoring model served by FastAPI; see its [model card](services/risk-service/MODEL_CARD.md) |
| [`services/mock-merchant`](services/mock-merchant) | Fake merchant that verifies signatures and fails on purpose |
| [`dashboard`](dashboard) | Accounts and ledger history, send money, transfer lookup, review queue, DLQ replay |
| [`infra`](infra), [`deploy/k8s`](deploy/k8s) | Docker Compose stack with Prometheus, Grafana and Jaeger; kustomize manifests for kind |
| [`loadtest`](loadtest), [`chaos`](chaos) | k6 scenarios and the failure-injection runner |

The full design, including failure scenarios, is in [docs/design.md](docs/design.md).

## Quick start

```bash
docker compose -f infra/docker-compose.yml --profile app up -d --build
docker compose -f infra/docker-compose.yml exec payments-api \
  python -m payments_api.create_api_client --name local --admin
```

Open the dashboard at http://localhost:8080 and paste the printed API key on the Settings page.
The webhook admin token for the dead-letter page is `local-admin-token-change-me`. The API's
Swagger UI is at http://localhost:8000/docs.

## Key design decisions

| Decision | Why | ADR |
|---|---|---|
| Money as integer minor units (`BIGINT`) | No rounding errors; the UI parses amounts with string arithmetic too | [0002](docs/adr/0002-integer-money.md) |
| Pessimistic row locks, taken in UUID order | Prevents double spending; a fixed lock order prevents deadlocks | [0003](docs/adr/0003-pessimistic-locking.md) |
| Idempotency keys stored in PostgreSQL | The stored answer commits in the same transaction as the transfer | [0004](docs/adr/0004-postgres-idempotency.md) |
| Rate limiter fails closed | No unlimited transfers while Redis is down | [0006](docs/adr/0006-rate-limit-failure-policy.md) |
| Transactional outbox, then Kafka | An event exists if and only if its transfer committed | [0007](docs/adr/0007-transactional-outbox.md), [0008](docs/adr/0008-kafka-for-events.md) |
| Risk call before the locking transaction, with a fallback | No network call while holding row locks; a risk-service outage never blocks payments | [0010](docs/adr/0010-risk-check-fallback.md) |
| Gradient-boosted trees, thresholds set by false-positive rate | Decline at 0.1% FPR, review at 2%: a stated cost to good customers | [0011](docs/adr/0011-risk-model.md) |
| Trace context stored in the outbox and webhook rows | One trace follows a transfer across async hops | [0012](docs/adr/0012-observability.md) |
| One image per service; plain manifests on kind | The same images run in Compose, CI and Kubernetes | [0013](docs/adr/0013-containers-and-kubernetes.md) |
| Dashboard types generated from OpenAPI; one idempotency key per submission | Backend changes surface as type errors; a double-click or retry moves money once | [0014](docs/adr/0014-dashboard.md) |

All ADRs are in [docs/adr/](docs/adr/).

## Testing

| Layer | What | Count |
|---|---|---|
| Backend | pytest against real PostgreSQL, Redis and Kafka (testcontainers); coverage 86–94% per service | 114 tests |
| Concurrency | Double spend, lock-order deadlock, and duplicate idempotency key races, each with many threads | in [`test_concurrency.py`](services/payments-api/tests/test_concurrency.py) |
| Ledger invariant | Checked after every database test: entries sum to 0 and every balance equals its entries | every test |
| Dashboard | Vitest and React Testing Library: double-click, retry with the same key, review queue, DLQ replay, ledger paging | 15 tests |
| End to end | Playwright in a real browser against the real services: create accounts, deposit, double-click send, check balances and ledger | 1 test |
| Load | k6: smoke, steady, spike, hot accounts | [docs/performance.md](docs/performance.md) |
| Chaos | Kill workers, stop risk-service, Kafka and Postgres under load | [docs/chaos.md](docs/chaos.md) |

CI runs all of these except load and chaos on every push, and builds every image.

## Results

All numbers come from saved runs on one Apple M4 laptop.

- **Risk model:** PR-AUC 0.963 against 0.563 for an IsolationForest baseline. The decline band
  catches 87.5% of fraud while declining 0.09% of good transfers. Serving p95 is 2.4–3.3 ms.
  ([model card](services/risk-service/MODEL_CARD.md))
- **Bottleneck found under load:** OpenMP started one thread per core for every prediction.
  Setting `OMP_NUM_THREADS=1` raised capacity from 107.6 to 143.1 transfers/s (+33%) and halved
  median latency at 100/s (22.9 to 11.4 ms). ([performance](docs/performance.md))
- **Chaos:** killing the webhook workers, or stopping risk-service or Kafka for 60 s, caused
  0 errors. No events were lost, and the ledger balanced after every run. Stopping Postgres
  turned up raw 500s; database errors now return a retryable 503. ([chaos](docs/chaos.md))
- **Kubernetes:** a rolling update of 5 payments-api pods under 30 transfers/s finished with
  0 errors in 4,500 requests. ([chaos](docs/chaos.md#rolling-update-on-kubernetes))

![Accounts page with balances and deposits](docs/images/dashboard-accounts.png)

## Dashboard development

```bash
cd dashboard
npm ci
npm run dev                # http://localhost:5173, proxies /api to localhost:8000 and :8001
npm run lint && npm run typecheck && npm test
E2E_API_KEY=<key> npm run test:e2e   # builds, serves on :4173, runs Playwright
scripts/export-openapi.sh && npm run gen:api   # after changing an API
```

## What the Docker stack runs

The quick start command starts Postgres, Redis, Kafka, Prometheus, Grafana and Jaeger, runs both
migrations, then starts all nine Settle processes on the same ports as below, plus the dashboard
on port 8080. Without `--profile app`, only the infrastructure starts, for running the services
from source.

## Run locally

```bash
docker compose -f infra/docker-compose.yml up -d postgres redis kafka
cd services/payments-api
cp .env.example .env
uv sync
uv run alembic upgrade head
uv run python -m payments_api.create_api_client --name local
uv run uvicorn payments_api.main:app --reload
```

Copy the API key printed by the client command and use Swagger's **Authorize** button to set
`X-API-Key`. Open `http://127.0.0.1:8000/docs` for the Swagger UI. Run checks from any service
directory:

```bash
uv run ruff check .
uv run ruff format --check .
uv run pytest --cov=payments_api   # or webhook_service, mock_merchant, risk_service
uv run alembic check                # payments-api and webhook-service
```

## Run the webhook pipeline

Each command runs in its own terminal, from the service directory, after `cp .env.example .env`
and `uv sync`. The `settle_webhooks` database is created when the Postgres volume is first made;
on an existing volume, run
`docker compose -f infra/docker-compose.yml exec postgres createdb -U settle settle_webhooks`.

```bash
# services/payments-api
uv run python -m payments_api.outbox_relay
uv run python -m payments_api.reconciliation   # re-checks the ledger invariant every minute

# services/webhook-service
uv run alembic upgrade head
uv run uvicorn webhook_service.main:app --port 8001
uv run python -m webhook_service.consumer
uv run python -m webhook_service.delivery_worker

# services/mock-merchant (fails 30% of requests by default)
uv run uvicorn mock_merchant.main:app --port 8002
```

Subscribe an account to the mock merchant, using the secret the merchant verifies with:

```bash
curl -X POST localhost:8001/admin/subscriptions \
  -H "X-Admin-Token: local-admin-token-change-me" -H "Content-Type: application/json" \
  -d '{"account_id": "<account id>", "url": "http://localhost:8002/webhooks",
       "secret": "mock-merchant-secret-change-me"}'
```

Then make a transfer from that account. `GET localhost:8001/admin/deliveries` (same admin
header) shows each delivery's attempts. To see the dead-letter queue, set the merchant to always fail with
`curl -X PUT localhost:8002/config/failure-rate -H "Content-Type: application/json" -d '{"failure_rate": 1}'`,
make another transfer, and watch it reach `GET /admin/dlq` after 8 attempts. Replay it with
`POST /admin/dlq/{id}/replay`.

## Run the risk service

payments-api calls the risk service at `RISK_SERVICE_URL` (default `http://localhost:8003`).
Without it, transfers still work through the fallback policy: up to $100 is approved and larger
amounts wait in the review queue.

```bash
# services/risk-service
uv run uvicorn risk_service.main:app --port 8003
uv run python -m risk_service.train            # optional: retrain the committed model
uv run python scripts/measure_latency.py       # p50/p95/p99 against the running service
```

Held transfers are listed at `GET /admin/transfers/review` and approved or declined with
`POST /admin/transfers/{id}/approve` or `/decline`. These need an admin API key:
`uv run python -m payments_api.create_api_client --name admin --admin`.

## Observability

```bash
docker compose -f infra/docker-compose.yml up -d --build prometheus grafana jaeger
```

| Tool | URL | What is there |
|---|---|---|
| Grafana | http://localhost:3000 | "Settle / Services (RED)" and "Settle / Payments flow" dashboards |
| Prometheus | http://localhost:9090/alerts | Alert rules; each has a section in [docs/runbook.md](docs/runbook.md) |
| Jaeger | http://localhost:16686 | Traces; set `OTEL_ENABLED=true` in each service's `.env` |

Every FastAPI service serves `GET /metrics`. The worker processes serve metrics on their own
ports: outbox relay 9101, reconciliation 9102, webhook consumer 9103, delivery worker 9104.
Logs are JSON lines with a `trace_id`. Prometheus and Grafana configs are baked into their
images, so rebuild them (`--build`) after editing files in `infra/`.

## Load tests

The scenarios are in [`loadtest/`](loadtest/): smoke, steady, spike, and hot-account contention.
Run payments-api with a high rate limit for the load-test key
(`TRANSFER_RATE_CAPACITY=1000000 TRANSFER_RATE_REFILL_PER_SECOND=1000000`), then:

```bash
cd loadtest
uv run --project ../services/payments-api python seed.py --api-key <key> --accounts 10000
k6 run -e API_KEY=<key> -e SCENARIO=steady -e RATE=100 -e LABEL=mine transfers.js
```

Raw k6 summaries are saved in `docs/perf-results/`; results and the bottleneck fix are written
up in [docs/performance.md](docs/performance.md).


## Chaos tests

With the Docker stack running (and a high transfer rate limit:
`TRANSFER_RATE_CAPACITY=1000000 TRANSFER_RATE_REFILL_PER_SECOND=1000000` when starting it),
[`chaos/run.py`](chaos/run.py) injects one failure while k6 sends transfers, then checks that
every event was delivered exactly once and that the ledger still balances:

```bash
cd chaos
uv run --project ../services/payments-api python run.py --api-key <key> webhook-crash
# or: risk-down, kafka-down, postgres-restart
```

Results are in [docs/chaos.md](docs/chaos.md).

## Kubernetes (kind)

```bash
deploy/k8s/kind-up.sh       # creates the cluster, loads the images, applies overlays/kind
kubectl -n settle exec deploy/payments-api -- python -m payments_api.create_api_client --name k8s
curl localhost:18000/health/ready     # dashboard: http://localhost:18080
```

Manifests are in [`deploy/k8s/`](deploy/k8s/): a kustomize base and a kind overlay. A rolling
update of payments-api under load is described in [docs/chaos.md](docs/chaos.md).
