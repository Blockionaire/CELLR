#!/usr/bin/env bash
# Runner set-up (not a check): the Postgres tools of the hosted server's major version, for pg_dump/pg_restore of the
# restore point and the OLD database (a pg_dump older than the server refuses). From the PostgreSQL project's own apt
# repository (PGDG). Prints the major version only; writes PGBIN to $GITHUB_ENV for the later steps.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"
hv_guard

major="$(($(hdb -c "show server_version_num") / 10000))"
[[ "$major" =~ ^1[5-9]$ ]] || die "unexpected server major version"
echo "server major version: $major"
if [ ! -x "/usr/lib/postgresql/$major/bin/pg_dump" ] || [ ! -x "/usr/lib/postgresql/$major/bin/initdb" ]; then
  sudo apt-get install -y -qq postgresql-common >/dev/null
  sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null
  sudo apt-get install -y -qq "postgresql-$major" >/dev/null
  # the runner needs the tools, not a running server
  sudo systemctl stop postgresql >/dev/null 2>&1 || true
fi
"/usr/lib/postgresql/$major/bin/pg_dump" --version
if [ -n "${GITHUB_ENV:-}" ]; then echo "PGBIN=/usr/lib/postgresql/$major/bin" >>"$GITHUB_ENV"; fi
