#!/usr/bin/env bash
# End to end with the Privacy Recovery Ledger ON: a throwaway MinIO with Object Lock as the ledger bucket, the app built
# from this checkout (`pnpm build` first), and the given Playwright specs (default: account and photo deletion). After
# the run, the restore tool verifies what the app wrote (counts only). By hand; CI runs the ledger's own suite
# (scripts/db-privacy-ledger-replay.sh). Never touches AWS.
#
#   bash scripts/e2e-privacy-ledger.sh [spec …]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MINIO_IMAGE="pgsty/minio:RELEASE.2026-08-04T00-00-00Z"
PORT="${PRL_E2E_MINIO_PORT:-29410}"
CONTAINER="cellr-prl-e2e-minio-$PORT"
cleanup() { docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; }
trap cleanup EXIT

# test-only credentials for a throwaway container on loopback, and a test keyring
KEY_ID="prl-e2e-$(openssl rand -hex 6)"
SECRET="$(openssl rand -hex 20)"
KEYS="e2e:$(openssl rand -base64 32)"
BUCKET="prl-e2e-$(openssl rand -hex 4)"
ENDPOINT="http://127.0.0.1:$PORT"
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$CONTAINER" -p "127.0.0.1:$PORT:9000" \
  -e MINIO_ROOT_USER="$KEY_ID" -e MINIO_ROOT_PASSWORD="$SECRET" "$MINIO_IMAGE" server /data >/dev/null
for _ in $(seq 1 60); do curl -sf "$ENDPOINT/minio/health/ready" >/dev/null 2>&1 && break; sleep 0.5; done

# the bucket: Object Lock (compliance mode) as in infra/privacy-ledger/ledger.cfn.yaml, one day's retention
(cd "$ROOT/scripts/privacy-ledger" && KEY_ID="$KEY_ID" SECRET="$SECRET" ENDPOINT="$ENDPOINT" BUCKET="$BUCKET" node --input-type=module -e '
  import { createHash } from "node:crypto";
  import { AwsClient } from "aws4fetch";
  const { KEY_ID, SECRET, ENDPOINT, BUCKET } = process.env;
  const aws = new AwsClient({ accessKeyId: KEY_ID, secretAccessKey: SECRET, service: "s3", region: "us-east-1" });
  const put = async (path, body, headers = {}) => {
    if (body) headers["content-md5"] = createHash("md5").update(body).digest("base64");
    const res = await fetch(await aws.sign(`${ENDPOINT}/${path}`, { method: "PUT", headers, ...(body ? { body } : {}) }));
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
  };
  await put(BUCKET, undefined, { "x-amz-bucket-object-lock-enabled": "true" });
  await put(`${BUCKET}?object-lock`, `<ObjectLockConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><ObjectLockEnabled>Enabled</ObjectLockEnabled><Rule><DefaultRetention><Mode>COMPLIANCE</Mode><Days>1</Days></DefaultRetention></Rule></ObjectLockConfiguration>`);
')

[ "$#" -gt 0 ] || set -- account.spec photos.spec
echo "• end to end with the ledger on: $*"
(cd "$ROOT/apps/web" && CI=1 E2E_PRIVACY_LEDGER_ENDPOINT="$ENDPOINT" E2E_PRIVACY_LEDGER_KEYS="$KEYS" \
  E2E_PRIVACY_LEDGER_BUCKET="$BUCKET" E2E_PRIVACY_LEDGER_KEY_ID="$KEY_ID" E2E_PRIVACY_LEDGER_SECRET="$SECRET" \
  pnpm exec playwright test --trace off "$@")

echo "• what the app wrote to the ledger"
(cd "$ROOT/scripts/privacy-ledger" && CELLR_PRIVACY_LEDGER_BUCKET="$BUCKET" CELLR_PRIVACY_LEDGER_REGION=us-east-1 \
  CELLR_PRIVACY_LEDGER_ENDPOINT="$ENDPOINT" AWS_ACCESS_KEY_ID="$KEY_ID" AWS_SECRET_ACCESS_KEY="$SECRET" \
  CELLR_PRIVACY_LEDGER_KEYS="$KEYS" pnpm exec tsx cli.ts verify)
