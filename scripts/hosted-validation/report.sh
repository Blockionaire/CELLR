#!/usr/bin/env bash
# Step 8 · report. One table of every check (PASS, FAIL, RESIDUAL, SKIP, INFO) with its counts and timings, and one of
# the steps (exit code, duration; a step that did not run says so). Also to the job summary ($GITHUB_STEP_SUMMARY),
# masked as the log is. Exits 1 on any FAIL, any failed step or any step that did not run.
set -uo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"
STEPS=(guard migrate privileges seed export-db restore replay-suite)
STEPS_TSV="$HV_WORK/steps.tsv"
touch "$HV_RESULTS" "$STEPS_TSV"

md() {
  local bad=0 s line rc ms
  echo "## Hosted validation"
  echo
  echo "| Step | Exit | Duration |"
  echo "| --- | --- | --- |"
  for s in "${STEPS[@]}"; do
    line="$(awk -F'\t' -v s="$s" '$1 == s { l = $0 } END { print l }' "$STEPS_TSV")"
    if [ -z "$line" ]; then
      echo "| $s | did not run | |"
      bad=1
      continue
    fi
    IFS=$'\t' read -r _ rc ms <<<"$line"
    [ "$rc" = 0 ] || bad=1
    printf '| %s | %s | %s s |\n' "$s" "$([ "$rc" = 0 ] && echo 0 || echo "**$rc**")" "$((ms / 1000))"
  done
  echo
  echo "| Result | Step | Check | Detail |"
  echo "| --- | --- | --- | --- |"
  awk -F'\t' '{ r = ($3 == "FAIL") ? "**FAIL**" : $3; gsub(/\|/, "\\|", $2); gsub(/\|/, "\\|", $4)
                printf "| %s | %s | %s | %s |\n", r, $1, $2, $4 }' "$HV_RESULTS"
  echo
  printf 'Totals: %s\n' "$(cut -f3 "$HV_RESULTS" | sort | uniq -c | awk '{ printf "%s%s %s", sep, $1, $2; sep = ", " }')"
  grep -qP '\tFAIL\t' "$HV_RESULTS" && bad=1
  echo
  if [ "$bad" = 0 ]; then echo "**Overall: PASS**"; else echo "**Overall: FAIL**"; fi
  return "$bad"
}

out="$(md)" && rc=0 || rc=$?
printf '%s\n' "$out" | hv_mask
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then printf '%s\n' "$out" | hv_mask >>"$GITHUB_STEP_SUMMARY"; fi
exit "$rc"
