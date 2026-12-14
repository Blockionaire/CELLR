# shellcheck shell=bash
# Shared by every step of the hosted validation (.github/workflows/hosted-validation.yml,
# docs/sprints/smart-cellar-3d/HOSTED-VALIDATION.md). Sourced, never run.
#
# Environment (in the workflow from the GitHub Environment `validation-tmp`; never written anywhere):
#   HV_DB_URL        the throwaway project's session pooler URI (with its password)
#   HV_API_URL       its https API URL
#   HV_SERVICE_KEY   its service role (or sb_secret_) key
#   HV_ALLOW_LOOPBACK=1   only for the rehearsal on a LOCAL stack: accepts http://127.0.0.1 / localhost targets
#
# Nothing here prints a secret, a connection string, a host, a project ref, a JWT, a user id or an e-mail address:
# every step runs through run.sh, which passes all output through hv_mask (below).

HV_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck disable=SC2034 # used by the steps that source this file
HV_DIR="$HV_ROOT/scripts/hosted-validation"
export HV_WORK="${HV_WORK:-${RUNNER_TEMP:-/tmp}/hosted-validation}" # the Node steps (common.mjs) read it too
(umask 077 && mkdir -p "$HV_WORK")
chmod 700 "$HV_WORK"
HV_RESULTS="$HV_WORK/results.tsv"

# sha256 (hex) of the lowercase project refs this harness must never touch: production, staging, and one more of the
# owner's projects. Only the hashes are in the repository.
HV_DENIED_REF_SHA256=(
  4cf656d8ff19c05a823337d0ee8125e837f583303423f582a45409e9ad63ac01
  21e3a39aa3fdfda6446664793a15274237802876b3ba6f3ae3aa26915373c619
  a0217706dc54ede4547dbf05af43df806cdab072a968e21298b5e2a5c9a048e6
)

# mask(): the privacy replay's own mask (ids, addresses, connection strings, hosts, IPs, quoted values, DETAIL lines).
# shellcheck source=../restore-privacy-replay.sh
source "$HV_ROOT/scripts/restore-privacy-replay.sh"

# Everything a step prints passes through this. On top of mask(): JWTs, Supabase keys, and the target's own ref and
# host, literally. A line that is only a test file's name (db-test.sh) keeps its dots.
hv_mask() {
  local extra=()
  [[ "${HV_REF:-}" =~ ^[a-z0-9]{20}$ ]] && extra=(-e "s/$HV_REF/<ref>/g")
  # tokens and keys first, whole (mask()'s host rule would otherwise take part of a JWT and leave the rest)
  sed -u -E \
    -e 's/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/<jwt>/g' \
    -e 's/sb_(secret|publishable)_[A-Za-z0-9_-]+/<key>/g' \
    -e '/^ *[0-9A-Za-z_]+\.test\.sql$/ s/\./~DOT~/g' \
    | mask \
    | sed -u -E "${extra[@]}" -e 's/~DOT~/./g'
}

# A workflow command (::add-mask::) must reach the runner unmasked: run.sh gives every step fd 3 for that.
hv_add_mask() {
  [ "${GITHUB_ACTIONS:-}" = true ] || return 0
  [ -n "$1" ] || return 0
  if { true >&3; } 2>/dev/null; then echo "::add-mask::$1" >&3; fi
}

# One result line: step, check, PASS|FAIL|INFO|RESIDUAL|SKIP, detail (counts, durations, sizes, hashes only).
record() {
  printf '%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "${4:-}" >>"$HV_RESULTS"
  printf '%-8s %-16s %s%s\n' "$3" "$1" "$2" "${4:+  ($4)}"
}
# ok CMD...: 0 when CMD succeeds, 1 when not (for `check`, safe under set -e)
ok() { if "$@"; then echo 0; else echo 1; fi; }
check() { # check STEP NAME 0|1 DETAIL
  if [ "$3" = 0 ]; then record "$1" "$2" PASS "${4:-}"; else record "$1" "$2" FAIL "${4:-}"; fi
}
now_ms() { date +%s%3N; }
die() {
  echo "STOP: $*"
  exit 1
}

# psql against the target, quiet and unaligned; errors stop the statement.
hdb() { psql "$HV_DB_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

# How many migrations the target records (0 where it has no history yet).
hv_history_count() {
  if [ "$(hdb -c "select to_regclass('supabase_migrations.schema_migrations') is not null")" = t ]; then
    hdb -c "select count(*) from supabase_migrations.schema_migrations"
  else
    echo 0
  fi
}

sha256_hex() { printf %s "$1" | sha256sum | cut -d' ' -f1; }

# The project ref the API URL names (sets HV_REF, HV_API_HOST); refuses anything it cannot tell.
hv_api_ref() {
  local url="$HV_API_URL"
  if [[ "$url" =~ ^https://([a-z0-9]{20})\.supabase\.co/?$ ]]; then
    HV_REF="${BASH_REMATCH[1]}"
    HV_API_HOST="$HV_REF.supabase.co"
  elif [ "${HV_ALLOW_LOOPBACK:-0}" = 1 ] && [[ "$url" =~ ^http://(127\.0\.0\.1|localhost):[0-9]+/?$ ]]; then
    HV_REF=local
    HV_API_HOST="${BASH_REMATCH[1]}"
  else
    die "the API URL is not https://<ref>.supabase.co: which project it is cannot be checked"
  fi
}

# The project ref the database URL names: the pooler's user (postgres.<ref>) or the direct host (db.<ref>.supabase.co).
hv_db_ref() {
  local url="$HV_DB_URL" rest user host
  [[ "$url" =~ ^postgres(ql)?://([^@/]+)@([^/?]+) ]] || die "the database URL is not a postgres:// URI with a user"
  user="${BASH_REMATCH[2]%%:*}"
  rest="${BASH_REMATCH[3]}"
  host="${rest%%:*}"
  HV_DB_HOST="$host"
  HV_DB_USER="$user"
  if [[ "$user" =~ ^postgres\.([a-z0-9]{20})$ ]]; then
    HV_DB_REF="${BASH_REMATCH[1]}"
  elif [[ "$host" =~ ^db\.([a-z0-9]{20})\.supabase\.co$ ]]; then
    HV_DB_REF="${BASH_REMATCH[1]}"
  elif [ "${HV_ALLOW_LOOPBACK:-0}" = 1 ] && [[ "$host" =~ ^(127\.0\.0\.1|localhost)$ ]]; then
    HV_DB_REF=local
  else
    die "the database URL names no project (neither user postgres.<ref> nor host db.<ref>.supabase.co)"
  fi
}

# The target is never one of the denied projects, and the database and the API are the same project.
hv_check_target() {
  : "${HV_API_URL:?HV_API_URL is not set}" "${HV_DB_URL:?HV_DB_URL is not set}"
  hv_api_ref
  hv_db_ref
  hv_add_mask "$HV_REF"
  hv_add_mask "$HV_API_HOST"
  hv_add_mask "$HV_DB_HOST"
  hv_add_mask "$HV_DB_USER"
  local h denied
  for ref in "$HV_REF" "$HV_DB_REF"; do
    [ "$ref" = local ] && continue
    h="$(sha256_hex "$ref")"
    for denied in "${HV_DENIED_REF_SHA256[@]}"; do
      [ "$h" != "$denied" ] || die "the target is a protected project (production, staging or another known one): refused"
    done
  done
  [ "$HV_REF" = "$HV_DB_REF" ] || die "the database URL and the API URL name different projects: refused"
  if [ "$HV_REF" = local ]; then
    [ "${GITHUB_ACTIONS:-}" != true ] || die "a loopback target is for the local rehearsal only"
  fi
}

# The throwaway marker must be there (guard.sh creates it on a fresh, empty project only).
hv_check_marker() {
  [ "$(hdb -c "select to_regclass('public.__validation_tmp_marker') is not null")" = t ] \
    || die "public.__validation_tmp_marker is missing: this is not the throwaway project (run the guard first)"
}

hv_guard() {
  hv_check_target
  hv_check_marker
}

# The synthetic people: validation-N@example.test (N = 0 the admin, 1-3 the pilot, 4-11 the restore scenario).
hv_email() { printf 'validation-%s@example.test' "$1"; }
