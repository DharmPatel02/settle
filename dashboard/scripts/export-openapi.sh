#!/usr/bin/env bash
# Writes each API's OpenAPI spec into dashboard/openapi/, from the FastAPI app itself.
# The TypeScript types in src/api/ are generated from these files (npm run gen:api).
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$root/dashboard/openapi"

export_spec() {
  local service="$1" module="$2" file="$3"
  (cd "$root/services/$service" && uv run --frozen --no-dev python -c \
    "import json, sys; from $module import app; json.dump(app.openapi(), sys.stdout, indent=2, sort_keys=True); print()") \
    > "$out/$file"
}

export_spec payments-api payments_api.main payments-api.json
export_spec webhook-service webhook_service.main webhook-service.json
