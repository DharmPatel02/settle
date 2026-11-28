"""Chaos scenarios: inject one failure into the Docker Compose stack while k6 sends transfers.

    docker compose -f infra/docker-compose.yml --profile app up -d --build
    cd chaos
    uv run --project ../services/payments-api python run.py --api-key <key> webhook-crash

Scenarios: webhook-crash, risk-down, kafka-down, postgres-restart. Each one:

1. seeds fresh source accounts (all subscribed to the mock merchant) and destination accounts,
2. runs k6 at --rate transfers/s for --duration seconds,
3. injects the failure at --inject-at seconds and recovers it --outage seconds later,
4. waits for the pipeline to drain, then checks every guarantee below and writes
   docs/chaos-results/<scenario>.json.

Guarantees checked after every scenario:
- every transfer event from the source accounts was published to Kafka (outbox drained),
- every event was consumed once (processed_events) and has exactly one delivery, all SUCCEEDED,
- the merchant received every event; duplicates are counted (delivery is at least once, the
  merchant dedupes by event_id, so its business logic runs once per event),
- the ledger invariant holds: entries sum to zero and every balance matches its entries.
"""

import argparse
import json
import subprocess
import sys
import threading
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx
import psycopg

ROOT = Path(__file__).resolve().parents[1]
COMPOSE = [
    "docker",
    "compose",
    "-f",
    str(ROOT / "infra" / "docker-compose.yml"),
    "--profile",
    "app",
]
PAYMENTS_DB = "postgresql://settle:settle@localhost:5432/settle"
WEBHOOKS_DB = "postgresql://settle:settle@localhost:5432/settle_webhooks"
API = "http://localhost:8000"
WEBHOOK_ADMIN = "http://localhost:8001"
MERCHANT = "http://localhost:8002"
PROMETHEUS = "http://localhost:9090"
ADMIN_HEADERS = {"X-Admin-Token": "local-admin-token-change-me"}
MERCHANT_SECRET = "mock-merchant-secret-change-me"

SCENARIOS = {
    # Hard-kill both webhook workers (no graceful shutdown), then start them again.
    "webhook-crash": (
        ["kill", "-s", "SIGKILL", "webhook-consumer", "webhook-delivery-worker"],
        ["start", "webhook-consumer", "webhook-delivery-worker"],
    ),
    "risk-down": (["stop", "risk-service"], ["start", "risk-service"]),
    "kafka-down": (["stop", "kafka"], ["start", "kafka"]),
    "postgres-restart": (["stop", "postgres"], ["start", "postgres"]),
}


def compose(*args: str) -> None:
    subprocess.run([*COMPOSE, *args], check=True, capture_output=True)


def log(message: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {message}", flush=True)


def seed(api_key: str, count: int, out: Path) -> dict[str, list[str]]:
    subprocess.run(
        [
            sys.executable,
            str(ROOT / "loadtest" / "seed.py"),
            "--api-key",
            api_key,
            "--accounts",
            str(count),
            "--hot",
            str(count),
            "--out",
            str(out),
        ],
        check=True,
        capture_output=True,
    )
    accounts = json.loads(out.read_text())
    with httpx.Client(base_url=WEBHOOK_ADMIN, headers=ADMIN_HEADERS) as client:
        for account_id in accounts["hot"]:
            client.post(
                "/admin/subscriptions",
                json={
                    "account_id": account_id,
                    # Resolved inside the Compose network by the delivery worker.
                    "url": "http://mock-merchant:8002/webhooks",
                    "secret": MERCHANT_SECRET,
                },
            ).raise_for_status()
    return accounts


class Sampler(threading.Thread):
    """Polls Prometheus once a second for the gauges that show the failure and recovery."""

    QUERIES = {
        "outbox_lag_seconds": 'max(settle_outbox_lag_seconds{job="outbox-relay"})',
        "risk_circuit_state": 'max(settle_risk_circuit_state{job="payments-api"})',
        "webhook_backlog": 'max(settle_webhook_backlog{job="webhook-delivery-worker"})',
    }

    def __init__(self) -> None:
        super().__init__(daemon=True)
        self.stop = threading.Event()
        self.samples: dict[str, list[float]] = {name: [] for name in self.QUERIES}

    def run(self) -> None:
        with httpx.Client(base_url=PROMETHEUS, timeout=2) as client:
            while not self.stop.wait(1):
                for name, query in self.QUERIES.items():
                    try:
                        result = client.get("/api/v1/query", params={"query": query}).json()
                        value = result["data"]["result"][0]["value"][1]
                        self.samples[name].append(float(value))
                    except httpx.HTTPError, KeyError, IndexError, ValueError:
                        pass  # a target is down during the outage; that is the point


def wait_for(description: str, check, timeout: float) -> float:
    started = time.monotonic()
    while time.monotonic() - started < timeout:
        try:
            if check():
                return time.monotonic() - started
        except Exception:  # noqa: BLE001 - services are expected to be failing here
            pass
        time.sleep(1)
    raise TimeoutError(f"timed out after {timeout:.0f}s waiting for {description}")


def scenario_events(sources: list[str]) -> list[str]:
    with psycopg.connect(PAYMENTS_DB) as conn:
        rows = conn.execute(
            "SELECT id::text, published_at IS NOT NULL FROM outbox_events "
            "WHERE partition_key = ANY(%s)",
            (sources,),
        ).fetchall()
    return [event_id for event_id, _ in rows], sum(1 for _, published in rows if not published)


def drained(sources: list[str]) -> bool:
    event_ids, unpublished = scenario_events(sources)
    if unpublished:
        return False
    with psycopg.connect(WEBHOOKS_DB) as conn:
        done = conn.execute(
            "SELECT COUNT(*) FROM webhook_deliveries WHERE event_id = ANY(%s::uuid[]) "
            "AND status = 'SUCCEEDED'",
            (event_ids,),
        ).fetchone()[0]
    return done == len(event_ids)


def ledger_check() -> dict[str, int]:
    with psycopg.connect(PAYMENTS_DB) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        ledger_sum = conn.execute("SELECT COALESCE(SUM(amount_minor), 0) FROM ledger_entries")
        ledger_sum = int(ledger_sum.fetchone()[0])
        mismatched = conn.execute(
            "SELECT COUNT(*) FROM accounts a LEFT JOIN (SELECT account_id, SUM(amount_minor) t "
            "FROM ledger_entries GROUP BY account_id) e ON e.account_id = a.id "
            "WHERE a.balance_minor <> COALESCE(e.t, 0)"
        ).fetchone()[0]
    return {"ledger_sum": ledger_sum, "balance_mismatches": int(mismatched)}


def verify(sources: list[str]) -> dict[str, object]:
    event_ids, unpublished = scenario_events(sources)
    with psycopg.connect(WEBHOOKS_DB) as conn:
        processed = conn.execute(
            "SELECT COUNT(*) FROM processed_events WHERE event_id = ANY(%s::uuid[])", (event_ids,)
        ).fetchone()[0]
        deliveries = dict(
            conn.execute(
                "SELECT status, COUNT(*) FROM webhook_deliveries WHERE event_id = ANY(%s::uuid[]) "
                "GROUP BY status",
                (event_ids,),
            ).fetchall()
        )
        per_event = conn.execute(
            "SELECT MAX(n) FROM (SELECT COUNT(*) n FROM webhook_deliveries "
            "WHERE event_id = ANY(%s::uuid[]) GROUP BY event_id) x",
            (event_ids,),
        ).fetchone()[0]
        attempts = conn.execute(
            "SELECT COALESCE(SUM(attempts), 0) FROM webhook_deliveries "
            "WHERE event_id = ANY(%s::uuid[])",
            (event_ids,),
        ).fetchone()[0]
    received = httpx.get(f"{MERCHANT}/received").json()
    missing = [event_id for event_id in event_ids if received.get(event_id, 0) == 0]
    duplicates = sum(1 for event_id in event_ids if received.get(event_id, 0) > 1)
    ledger = ledger_check()
    checks = {
        "all_events_published": unpublished == 0,
        "every_event_consumed_once": processed == len(event_ids),
        "one_delivery_per_event": (per_event or 0) == 1
        and sum(deliveries.values()) == len(event_ids),
        "all_deliveries_succeeded": deliveries.get("SUCCEEDED", 0) == len(event_ids),
        "merchant_received_every_event": not missing,
        "ledger_invariant_holds": ledger["ledger_sum"] == 0 and ledger["balance_mismatches"] == 0,
    }
    return {
        "events": len(event_ids),
        "unpublished": unpublished,
        "processed_events": processed,
        "deliveries_by_status": deliveries,
        "delivery_attempts": int(attempts),
        "merchant_missing": len(missing),
        "merchant_duplicates": duplicates,
        "ledger": ledger,
        "checks": checks,
        "passed": all(checks.values()),
    }


def k6_summary(path: Path) -> dict[str, object]:
    metrics = json.loads(path.read_text())["metrics"]

    def count(name: str) -> int:
        return int(metrics.get(name, {}).get("values", {}).get("count", 0))

    duration = metrics["http_req_duration"]["values"]
    failed = metrics["http_req_failed"]["values"]
    return {
        "requests": count("http_reqs"),
        "errors": int(failed.get("passes", 0)),
        "error_rate": round(failed["rate"], 4),
        "completed": count("transfers_completed"),
        "pending_review": count("transfers_pending_review"),
        "declined_or_rejected": count("transfers_declined_or_rejected"),
        "p95_ms": round(duration["p(95)"], 1),
        "max_ms": round(duration["max"], 1),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run one chaos scenario.")
    parser.add_argument("scenario", choices=SCENARIOS)
    parser.add_argument("--api-key", required=True)
    parser.add_argument("--rate", type=int, default=30)
    parser.add_argument("--duration", type=int, default=180)
    parser.add_argument("--inject-at", type=int, default=30)
    parser.add_argument("--outage", type=int, default=60)
    parser.add_argument("--accounts", type=int, default=200)
    args = parser.parse_args()

    results_dir = ROOT / "docs" / "chaos-results"
    results_dir.mkdir(parents=True, exist_ok=True)
    accounts_file = Path(__file__).with_name("accounts.json")
    httpx.put(f"{MERCHANT}/config/failure-rate", json={"failure_rate": 0}).raise_for_status()

    log(f"{args.scenario}: seeding {args.accounts} subscribed sources")
    accounts = seed(args.api_key, args.accounts, accounts_file)
    sources = accounts["hot"]

    sampler = Sampler()
    sampler.start()
    k6 = subprocess.Popen(
        [
            "k6",
            "run",
            "-q",
            "-e",
            f"API_KEY={args.api_key}",
            "-e",
            "SCENARIO=chaos",
            "-e",
            f"RATE={args.rate}",
            "-e",
            f"DURATION={args.duration}s",
            "-e",
            f"LABEL={args.scenario}",
            "-e",
            f"ACCOUNTS={accounts_file}",
            "-e",
            f"SUMMARY_DIR={results_dir}",
            str(ROOT / "loadtest" / "transfers.js"),
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    inject, recover = SCENARIOS[args.scenario]
    time.sleep(args.inject_at)
    log(f"inject: docker compose {' '.join(inject)}")
    injected_at = time.monotonic()
    compose(*inject)
    time.sleep(args.outage)
    log(f"recover: docker compose {' '.join(recover)}")
    compose(*recover)
    recovery = wait_for(
        "payments-api ready", lambda: httpx.get(f"{API}/health/ready").status_code == 200, 120
    )
    log(f"payments-api ready {recovery:.0f}s after recovery started")
    k6.wait()
    log("k6 finished; waiting for the pipeline to drain")
    drain = wait_for("outbox and deliveries to drain", lambda: drained(sources), 300)
    sampler.stop.set()

    result = {
        "scenario": args.scenario,
        "ran_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "load": {"rate_per_second": args.rate, "duration_seconds": args.duration},
        "failure": {
            "inject": " ".join(inject),
            "recover": " ".join(recover),
            "outage_seconds": args.outage,
            "injected_after_seconds": args.inject_at,
        },
        "recovery": {
            "seconds_since_injection_until_drained": round(time.monotonic() - injected_at, 1),
            "drain_seconds_after_load": round(drain, 1),
        },
        "k6": k6_summary(results_dir / f"chaos-{args.scenario}.json"),
        "max_during_run": {
            name: max(values, default=None) for name, values in sampler.samples.items()
        },
        "final": {
            name: (values[-1] if values else None) for name, values in sampler.samples.items()
        },
        **verify(sources),
    }
    (results_dir / f"{args.scenario}.json").write_text(json.dumps(result, indent=2) + "\n")
    (results_dir / f"chaos-{args.scenario}.json").rename(results_dir / f"{args.scenario}-k6.json")
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["passed"] else 1)


if __name__ == "__main__":
    main()
