#!/usr/bin/env bash
# Runs one step of the hosted validation with ALL of its output masked (lib.sh hv_mask): no secret, connection string,
# host, project ref, JWT, user id or e-mail address reaches the log. fd 3 is the raw log, for ::add-mask:: only.
#
#   bash scripts/hosted-validation/run.sh <step> [args]     (<step>.sh or <step>.mjs in this folder)
set -uo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"
step="${1:?usage: run.sh <step> [args]}"
shift
# the target's ref, for the literal mask (nothing is printed here)
if [[ "${HV_API_URL:-}" =~ ^https://([a-z0-9]{20})\.supabase\.co/?$ ]]; then export HV_REF="${BASH_REMATCH[1]}"; fi

started="$(now_ms)"
{
  if [ -f "$HV_DIR/$step.sh" ]; then
    bash "$HV_DIR/$step.sh" "$@"
  else
    node "$HV_DIR/$step.mjs" "$@"
  fi 2>&1 3>&4 | hv_mask
} 4>&1
rc=$?
printf '%s\t%s\t%s\n' "$step" "$rc" "$(($(now_ms) - started))" >>"$HV_WORK/steps.tsv"
exit "$rc"
