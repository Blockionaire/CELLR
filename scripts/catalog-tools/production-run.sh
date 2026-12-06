#!/usr/bin/env bash
# The production catalogue run (.github/workflows/production-catalog.yml). Every tool here connects through
# production.ts only: a manual run of main in the cellr-production-catalog environment, with the typed ref, against a
# database that says it is production. Output: pass/fail and the provider's catalogue counts; nothing about people.
#
#   bash scripts/catalog-tools/production-run.sh preflight|dry-run|import|verify|acceptance <runner temp dir>
#
# acceptance (ACTIVATION.md B6.5) is READ-ONLY and needs only the wines file (the benchmark's coverage).
set -euo pipefail
MODE="${1:?preflight|dry-run|import|verify|acceptance}"
TMP="${2:?runner temp dir}"
: "${PRODUCTION_DB_URL:?}" "${PRODUCTION_REF:?}" "${CONFIRM_REF:?}" "${BACKUP_CHECKED:?}" "${XW_SHA:?}" "${RT_SHA:?}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/scripts/catalog-tools"
T=(pnpm --silent exec tsx)
DB=(--db env:PRODUCTION_DB_URL --production "$PRODUCTION_REF" --confirm "$CONFIRM_REF")
XW="$TMP/XWines_Full_100K_wines.csv"
RT="$TMP/XWines_Full_21M_ratings.csv"
WORK="$TMP/work"
mkdir -p "$WORK"; chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT
j() { node -e "const r=require('$1');console.log($2)"; }
pre() { "${T[@]}" production-preflight.ts "${DB[@]}" --provider xwines --backup-checked "$BACKUP_CHECKED" "$@"; }
counts() { j "$1" "JSON.stringify({rows:r.rows??r.units,inserted:r.inserted,updated:r.updated,unchanged:r.unchanged,invalid:r.invalid,no_record:r.no_record,withdrawn_record:r.withdrawn_record,finish:r.finish?{units:r.finish.units,ratings:r.finish.ratings,removed:r.finish.removed,withdrawn:r.finish.withdrawn}:null,seconds:r.seconds})"; }
aggregate() {
  "${T[@]}" ratings.ts aggregate --file "$RT" --sha256 "$RT_SHA" --wines "$XW" --units "$WORK/units.jsonl" --tmp "$WORK" \
    --out "$WORK/aggregate.json" >/dev/null
  j "$WORK/aggregate.json" "'• ratings aggregated: ' + JSON.stringify({rows:r.rows,invalid:r.invalid_total,units:r.units,ratings:r.ratings_kept,peak_rss_mb:r.peak_rss_mb})"
}
REC=("${T[@]}" import.ts "${DB[@]}" --provider xwines --file "$XW" --sha256 "$XW_SHA" --dataset-version "$VERSION"
     --source-url "$XW_URL" --retrieved-at "$(date -u +%F)")
RAT() { "${T[@]}" ratings.ts import "${DB[@]}" --provider xwines --units "$WORK/units.jsonl" --report "$WORK/aggregate.json" \
     --dataset-version "$VERSION" --source-url "$XW_URL" --retrieved-at "$(date -u +%F)" "$@"; }

case "$MODE" in
preflight)
  pre --phase before
  ;;
dry-run)
  pre --phase before
  "${REC[@]}" --out "$WORK/records.json" >/dev/null
  echo "• records (dry run): $(counts "$WORK/records.json")"
  aggregate
  RAT --out "$WORK/ratings.json" >/dev/null
  echo "• ratings (dry run): $(counts "$WORK/ratings.json")"
  ;;
import)
  pre --phase before
  "${REC[@]}" --apply --withdraw-missing --out "$WORK/records.json" >/dev/null
  echo "• records: $(counts "$WORK/records.json")"
  j "$WORK/records.json" "process.exit(r.invalid===0?0:1)"
  aggregate
  RAT --apply --remove-missing --out "$WORK/ratings.json" >/dev/null
  echo "• ratings: $(counts "$WORK/ratings.json")"
  j "$WORK/ratings.json" "process.exit(r.finish&&r.finish.units===r.declared.units?0:1)"
  ;;
verify)
  aggregate
  # the checksum-fixed file holds exactly this many records (verified locally and on staging)
  RECORDS=100646
  UNITS=$(j "$WORK/aggregate.json" "r.units")
  RATINGS=$(j "$WORK/aggregate.json" "r.ratings_kept")
  pre --phase after --expect-records "$RECORDS" --expect-units "$UNITS" --expect-ratings "$RATINGS"
  ;;
acceptance)
  # READ-ONLY, after B6 and before C3 (ACTIVATION.md B6.5): the search the app runs (private.catalog_search_impl)
  # over the real X-Wines records while their scope is still off (the hidden path, scopes array['off']), on the real
  # production data. In order: the preflight; the state (verify-api-closed.sql, verify-production-catalog.sql, the
  # provider's scope and counts, a signed-in person finds nothing of X-Wines); the benchmark through the hidden path
  # without a household; the ladder at 1, 2, 4, 8 and 16 concurrent through the transaction pooler; the state again,
  # which must be identical; the verdict. Every search is a read-only transaction or a read-only session; no provider
  # is changed, nothing is written. The exit code follows the measurement's validity; the release gate (proposed, to
  # be confirmed by the owner) is reported. Output: counts and timings only; every work file is removed at the exit.
  A=("${T[@]}" acceptance.ts)
  STATE=("${A[@]}" state "${DB[@]}" --provider xwines)
  GATE=(--gate-p95 250 --gate-level 4 --gate-report 8)
  pre --phase before
  echo "• state before"
  "${STATE[@]}" --out "$WORK/state-before.json"
  "${T[@]}" benchmark.ts --file "$XW" --set "$ROOT/eval/catalog/benchmark.json" "${DB[@]}" --path hidden \
    --household 00000000-0000-0000-0000-000000000000 --out "$WORK" >/dev/null
  j "$WORK/benchmark-results.json" "'• benchmark (hidden path, no household): ' + JSON.stringify((({sprint_004a_set:a,all_positive:p,perturbation:t,near_twins:n,filter:f,provider_marked_verified,errors,queries_with_duplicate_rows,empty_results})=>({set_004a:{top1:a.top1,top3:a.top3,top8:a.top8,not_found:a.not_found,of:a.with_covered_record},all_positive:{top1:p.top1,top3:p.top3,top8:p.top8,not_found:p.not_found,of:p.with_covered_record},perturbation:{top8:t.top8,of:t.with_covered_record},sibling_first:n.sibling_offered_first.length,filter_violations:f.rows_contradicting_the_filter,provider_marked_verified,duplicates:queries_with_duplicate_rows,empty:empty_results,errors}))(r.summary.search))"
  rc=0
  "${T[@]}" ladder.ts run "${DB[@]}" --set "$ROOT/eval/catalog/benchmark.json" --path hidden --provider xwines \
    --levels 1,2,4,8,16 --searches 4000,4000,4000,4000,4000 --batch auto --max-batch 600 \
    --out-dir "$WORK" "${GATE[@]}" >/dev/null || rc=$?
  [ -f "$WORK/ladder-summary.json" ] || { echo "the ladder wrote no summary (exit $rc)" >&2; exit 1; }
  j "$WORK/ladder-summary.json" "r.levels.map(l=>'• c'+l.level+': '+JSON.stringify({clients:l.clients,batch:l.batch,searches:l.searches,errors:l.errors.count,sql:l.sql,client:l.client,per_s:l.throughput_per_s,in_postgres:{peak:l.database_concurrency.peak,mean:l.database_concurrency.mean,mean_exact:l.database_concurrency.exact&&l.database_concurrency.exact.mean,steady:l.database_concurrency.steady_share_at_target},other_active:l.activity_sampler&&l.activity_sampler.mean_other_active,per_search:l.per_search})).join('\n')"
  j "$WORK/ladder-summary.json" "'• sources: ' + JSON.stringify(r.sources)"
  echo "• state after"
  # read whatever happened above; the verdict below re-checks both files (fail-closed when one is missing)
  "${STATE[@]}" --out "$WORK/state-after.json" || rc=1
  "${A[@]}" compare --before "$WORK/state-before.json" --after "$WORK/state-after.json" || rc=1
  "${A[@]}" verdict --ladder "$WORK/ladder-summary.json" --benchmark "$WORK/benchmark-results.json" \
    --before "$WORK/state-before.json" --after "$WORK/state-after.json" "${GATE[@]}" || rc=1
  [ "$rc" = 0 ] || { echo "the acceptance run is not valid (exit $rc): its numbers do not count" >&2; exit 1; }
  ;;
*) echo "unknown mode $MODE" >&2; exit 1 ;;
esac
