# ADR 0013: One image per service, and plain manifests on kind

- Status: Accepted
- Date: 2026-11-27

## Context

Settle runs nine long-lived processes (four APIs, four workers, and the reconciliation job), two
migration steps, and three pieces of infrastructure. It has to run the same way in three places:
on a laptop with Docker Compose, in CI, and on a local Kubernetes cluster.

## Decision

- **One image per service**, multi-stage, on `python:3.14-slim` with uv. Dependencies install
  in their own cached layer before the source. `--no-editable` installs the package into the
  virtualenv, so the runtime stage copies only `.venv` plus the files read at runtime
  (migrations, the model). The runtime image has no uv, runs as uid 10001, and has a health
  check. The same payments-api image runs the API, the outbox relay, reconciliation, and
  `alembic upgrade head`; only the command differs.
- **Config is baked into infrastructure images** (Prometheus, Grafana, the Postgres init script)
  instead of bind-mounted, so the stack starts even where Docker cannot mount the repository
  folder.
- **Kubernetes with kustomize:** a `base` with every Deployment, Service, ConfigMap, Secret and
  migration Job, and an `overlays/kind` that adds NodePorts and lifts the rate limit for load
  tests. Pods run as non-root with a read-only root filesystem and no capabilities, and have
  resource requests and limits.
- **Probes:** readiness is `/health/ready` (checks Postgres), liveness is `/health/live`
  (checks nothing external). Workers have no HTTP API, so liveness checks their metrics server.
- **Rolling updates of payments-api:** `maxUnavailable: 0`, `maxSurge: 1`, and a 5-second
  `preStop` sleep. The pod keeps serving while its endpoint is removed from the Service.
  Uvicorn then finishes in-flight requests on SIGTERM. A HorizontalPodAutoscaler scales
  between 2 and 5 replicas on CPU.
- **Postgres, Redis and Kafka as small manifests with the official images** (the same as in
  Compose and the tests), not Helm charts.

## Alternatives

- **Helm charts for the infrastructure (for example Bitnami):** production-grade options for
  replication and backups. But they add a tool and a second set of images that differ from
  Compose and the tests. Bitnami also cut back its free image catalogue in 2025, which
  those charts depend on. For a one-node local cluster, three short manifests are easier to read and debug. A
  real deployment would use managed Postgres and Kafka instead of either.
- **One image for all services:** fewer builds, but every service would carry scikit-learn
  and Kafka client libraries it does not use.
- **Run migrations in an init container:** simple, but every replica would race to migrate on
  start. A Job runs once.
- **`kubectl port-forward` instead of NodePorts:** no cluster config, but it pins one pod and
  drops the connection when that pod is replaced, which defeats a rolling-update test.

## Consequences

Compose, CI and Kubernetes run byte-identical images. Changing an infrastructure config file
needs an image rebuild (`--build`). Kafka in the local cluster keeps no data across restarts;
the outbox in Postgres stays the durable source of events. The local Postgres is a single pod
with a 2 GiB volume and no replication or backups.
