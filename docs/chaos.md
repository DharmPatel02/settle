# Chaos and reliability tests

Each failure was injected into the Docker Compose stack while k6 sent transfers. The runner is
[`chaos/run.py`](../chaos/run.py), and every number below comes from its output in
[`chaos-results/`](chaos-results/): one `<scenario>.json` with the checks, and the raw k6
summary in `<scenario>-k6.json`.

## Method

- **Load:** 30 transfers/s for 3 minutes from 2,000 freshly seeded source accounts, every one
  subscribed to the mock merchant (failure rate set to 0), to 2,000 destination accounts.
- **Failure:** injected 30 seconds in, recovered after the outage shown.
- **After the load:** the runner waits until every event is published and every webhook
  delivered, then checks:
  - every transfer event was published to Kafka,
  - every event was consumed once (`processed_events`) and has exactly one delivery, which
    succeeded,
  - the merchant received every event (duplicates are counted, not hidden),
  - the ledger still balances: entries sum to 0 and every balance equals its entries.
- **Machine:** the same Apple M4 laptop as `docs/performance.md`.

## Results

| Scenario | Failure | Requests | Errors | Events delivered | Duplicates at merchant | Ledger | Result |
|---|---|---|---|---|---|---|---|
| webhook-crash | `kill -s SIGKILL` consumer and delivery worker, 20 s | 5,401 | 0 | 5,401 / 5,401 | 1 | balanced | pass |
| risk-down | `stop risk-service`, 60 s | 5,401 | 0 | 5,401 / 5,401 | 0 | balanced | pass |
| kafka-down | `stop kafka`, 60 s | 5,401 | 0 | 5,401 / 5,401 | 0 | balanced | pass |
| postgres-restart | `stop postgres`, 15 s | 5,401 | 497 (9.2%) | 4,904 / 4,904 | 0 | balanced | pass |

"Events delivered" counts the events written for transfers that the API accepted. Transfers that
failed while Postgres was down were never written, so they have no event. Their clients got an
error and can retry with the same idempotency key.

### Kill the webhook workers

Both processes were killed with SIGKILL, so neither could shut down cleanly. While they were
down the delivery backlog reached **448**. After the restart it drained, and everything was
delivered **1.4 s** after the load ended. 5,403 attempts were made for 5,401 deliveries, and the
merchant saw **one event twice**. That is at-least-once delivery working as designed: a delivery
was mid-send when its worker died, and its lease expired, so another pass sent it again. The
merchant's dedupe by `event_id` flagged the second copy, so its business logic ran once. The
consumer's offset is committed only after its database commit, and `processed_events` caught
any redelivered messages, so no event got two delivery rows.

### Stop risk-service

The breaker opened on the 5th failed call. The logs show 4 connection errors, then
`circuit_open`, because pybreaker reports the tripping call as an open-circuit error. For the next 60 seconds transfers went straight
to the fallback policy without calling risk-service. Every 30 seconds one trial call went
through, failed, and reopened the breaker, until risk-service came back and the breaker closed.
There were no 5xx errors. p95 was 101.7 ms, and the slowest request (2.0 s) came from the few
calls made before the breaker opened. Those calls failed on connection, most likely while
looking up the stopped container's name, which httpx's 150 ms timeout does not cover. After that
no request waited on risk-service.

### Stop Kafka for 60 seconds

Transfers kept succeeding: the API writes events to the outbox in Postgres and never talks to
Kafka directly. Outbox lag rose to **63.5 s** (the `OutboxLagHigh` alert fires above 30 s for
a minute). When Kafka came back, the relay published the backlog and the delivery backlog peaked
at 653. Lag returned to 0, and every event was delivered 0.4 s after the load ended. No events
were lost.

### Stop Postgres for 15 seconds

Nothing can succeed without the database, so 497 requests failed during the outage. The app
recovered without anyone stepping in: `pool_pre_ping` discards dead connections, and the first
requests after Postgres returned succeeded. Every accepted transfer was delivered, and the ledger
balanced. In-flight transactions rolled back as a whole, so no half-written transfer was left
behind.

**What this changed.** The first run of this scenario (`postgres-restart-before-fix.json`)
returned **500 Internal Server Error** for all 500 failed requests, with a stack trace logged for
each. A 500 tells a client the server has a bug and the request should not be retried, but this
failure was temporary, and transfers are safe to retry because of idempotency keys. payments-api
and webhook-service now turn database errors into a **503 problem response with `Retry-After:
2`** and log one warning line. The second run (in the table) failed the same way during the
outage, but every error was a 503: 496 connection failures and 1 connection timeout, with no
stack traces.

## Rolling update on Kubernetes

Run on kind (Kubernetes v1.37, one node) with the manifests in `deploy/k8s/`
([`kind-rolling-update.json`](chaos-results/kind-rolling-update.json)):

- **Load:** 30 transfers/s for 150 seconds through the payments-api NodePort.
- **Update:** 30 seconds in, `kubectl rollout restart deployment/payments-api`.
- **Replicas:** 5. The autoscaler had scaled payments-api from 2 to 5 during account seeding
  just before, because CPU was above its 70% target.
- **Result:** all 5 pods replaced in **30 s**, with **0 errors in 4,500 requests**. p95 was
  101.7 ms and the maximum 784 ms.

Three settings make this work:
- `maxUnavailable: 0`: a new pod must pass readiness before an old one is removed.
- Readiness on `/health/ready`: a pod that cannot reach Postgres gets no traffic.
- A 5-second `preStop` sleep: a terminating pod keeps serving while it is removed from the
  Service, then uvicorn finishes in-flight requests on SIGTERM.
