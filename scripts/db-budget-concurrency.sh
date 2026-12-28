#!/usr/bin/env bash
# The platform AI budget under real concurrency, on a throwaway Postgres like scripts/db-test.sh.
#   bash scripts/db-budget-concurrency.sh
# 1. 20 separate sessions ask for a hold at the same moment; the daily limit has room for exactly 7. Passes when exactly
#    7 holds are granted (no overspend, no lost room).
# 2. One session settles calls, one after the other, as the server does (usage written, then the hold given back, each
#    committed on its own) while another keeps asking for room. At every moment the limit is used up exactly, so not one
#    request may be granted. The function from before 0092 read the usage and the holds in two statements and could miss
#    a call that was settled in between; how often it does here is printed first, to show that the test can see it.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
start_temp_cluster 25497
apply_schema "$ROOT"
for i in $(seq 1 20); do
  psql "$PGURL" -X -qtA -c "select public.ai_budget_hold('sommelier_chat', 1000, 7000, null) is not null" >"$OUT/$i" &
done
wait
granted=$(cat "$OUT"/* | grep -c '^t$' || true)
held=$(psql "$PGURL" -X -qtA -c "select coalesce(sum(estimate_usd_micro), 0) from public.ai_budget_holds")
echo "• granted $granted of 20 (room for 7), held ${held} micro-USD"
[ "$granted" = 7 ] && [ "$held" = 7000 ] || exit 1

# ---- 2. settling while checking ------------------------------------------------------------------------------------
sql() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 "$@"; }
U=aaaaaaaa-0000-0000-0000-0000000000b1
# The function as 0017 made it, under another name.
sed -n '/^create function public.ai_budget_hold(/,/^end \$\$;/p' "$ROOT"/supabase/migrations/*000017_*.sql |
  sed '1s/ai_budget_hold/ai_budget_hold_before/' >"$OUT/before.sql"
grep -q 'function public.ai_budget_hold_before(' "$OUT/before.sql"
sql -f "$OUT/before.sql"
# Many rows of this month that cost nothing: reading the usage then takes long enough for a call to be settled meanwhile.
sql -c "insert into auth.users (id, email) values ('$U', 'budget-race@example.test')" \
  -c "insert into public.ai_usage (user_id, task, model, status, cost_usd_micro)
      select '$U', 'wine_insight', 'm', 'ok', 0 from generate_series(1, 150000)" \
  -c "analyze public.ai_usage"

# At every commit at least 1000 is used: the hold, or the usage, or both. Then the next hold, and only then the usage of
# the last call is made free again.
settle() {
  sql <<SQL
do \$\$
declare h uuid; u bigint; stop_at timestamptz := clock_timestamp() + interval '9 seconds'; n int := 0;
begin
  while clock_timestamp() < stop_at loop
    select id into h from public.ai_budget_holds where task = 'settled' limit 1;
    insert into public.ai_usage (user_id, task, model, status, cost_usd_micro)
      values ('$U', 'settled', 'm', 'ok', 1000) returning id into u;
    commit;
    delete from public.ai_budget_holds where id = h;
    commit;
    insert into public.ai_budget_holds (task, estimate_usd_micro) values ('settled', 1000);
    commit;
    update public.ai_usage set cost_usd_micro = 0 where id = u;
    commit;
    n := n + 1;
  end loop;
  raise notice 'settled % calls', n;
end \$\$;
SQL
}
# Asks for the least there is, for a while; prints "<asked> <granted>".
ask() {
  sql <<SQL
create temp table seen (asked int, granted int);
do \$\$
declare r uuid; stop_at timestamptz := clock_timestamp() + interval '7 seconds'; a int := 0; g int := 0;
begin
  while clock_timestamp() < stop_at loop
    r := public.$1('asked', 1, null, 1000);
    a := a + 1;
    if r is not null then g := g + 1; delete from public.ai_budget_holds where id = r; end if;
    commit;
  end loop;
  insert into seen values (a, g);
end \$\$;
select asked || ' ' || granted from seen;
SQL
}
for f in ai_budget_hold_before ai_budget_hold; do
  sql -c "delete from public.ai_budget_holds" -c "insert into public.ai_budget_holds (task, estimate_usd_micro) values ('settled', 1000)"
  settle 2>"$OUT/settled" & settling=$!
  sleep 1
  read -r asked wrongly < <(ask "$f")
  wait "$settling"
  echo "• $f: asked $asked times while $(grep -o 'settled [0-9]* calls' "$OUT/settled"), granted $wrongly (must be 0 from 0092 on)"
done
# the last of the two is the function as it is now
[ "$asked" -ge 20 ] && [ "$wrongly" = 0 ]
