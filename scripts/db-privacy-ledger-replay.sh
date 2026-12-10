#!/usr/bin/env bash
# The Privacy Recovery Ledger's restore, end to end (docs/BACKUP-RECOVERY.md §7.6): a throwaway Postgres 16 with the
# Supabase shim and every migration, and MinIO with Object Lock (compliance mode) as the ledger bucket. The app's own
# write path and relay (apps/web/src/server/privacy-ledger) write the ledger; the restore tool
# (scripts/privacy-ledger) verifies, plans, applies and certifies the replay into restored copies of the database.
# Scenarios: scripts/privacy-ledger/test/replay.it.test.ts.
#
#   bash scripts/db-privacy-ledger-replay.sh
#   PRL_IT_S3_ENDPOINT=http://127.0.0.1:9000 PRL_IT_S3_KEY=… PRL_IT_S3_SECRET=…  → use a MinIO you started yourself
#   CI (job privacy-ledger) runs this script as it is: it starts the same pinned MinIO image with docker.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
MINIO_IMAGE="pgsty/minio:RELEASE.2026-08-04T00-00-00Z"
CONTAINER=""
cleanup() {
  stop_temp_cluster
  if [ -n "$CONTAINER" ]; then docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

if [ -z "${PRL_IT_S3_ENDPOINT:-}" ]; then
  port="${PRL_IT_MINIO_PORT:-29400}"
  # test-only credentials for a throwaway container on loopback
  PRL_IT_S3_KEY="prl-it-$(openssl rand -hex 6)"
  PRL_IT_S3_SECRET="$(openssl rand -hex 20)"
  CONTAINER="cellr-prl-minio-$port"
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  docker run -d --name "$CONTAINER" -p "127.0.0.1:$port:9000" \
    -e MINIO_ROOT_USER="$PRL_IT_S3_KEY" -e MINIO_ROOT_PASSWORD="$PRL_IT_S3_SECRET" \
    "$MINIO_IMAGE" server /data >/dev/null
  PRL_IT_S3_ENDPOINT="http://127.0.0.1:$port"
  for _ in $(seq 1 60); do curl -sf "$PRL_IT_S3_ENDPOINT/minio/health/ready" >/dev/null 2>&1 && break; sleep 0.5; done
  curl -sf "$PRL_IT_S3_ENDPOINT/minio/health/ready" >/dev/null || { echo "MinIO did not start" >&2; docker logs "$CONTAINER" | tail -20 >&2; exit 1; }
fi
export PRL_IT_S3_ENDPOINT PRL_IT_S3_KEY PRL_IT_S3_SECRET

echo "• Postgres 16: shim, migrations, test helpers"
start_temp_cluster "${PRL_IT_PG_PORT:-25486}"
apply_schema "$ROOT"
"${PSQL[@]}" -X -v ON_ERROR_STOP=1 -q -f "$ROOT/supabase/tests/_framework.sql"
export PRL_IT_PGURL="$PGURL"

echo "• scenarios"
cd "$ROOT/scripts/privacy-ledger"
pnpm exec vitest run --config vitest.it.config.ts
