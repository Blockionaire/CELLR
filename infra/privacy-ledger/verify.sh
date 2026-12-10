#!/usr/bin/env bash
# shellcheck disable=SC2317  # the checks are functions run through check(), which shellcheck cannot follow
# Read-only check of the privacy ledger's AWS side against what the code and docs/BACKUP-RECOVERY.md §7.6 rely on.
# Run by the owner in AWS CloudShell (no local keys; CloudShell sets the region), under the owner read role (it has
# exactly the read rights this needs), after every change:
#
#   CELLR_PRIVACY_LEDGER_BUCKET=<bucket> bash infra/privacy-ledger/verify.sh
#
# It reads configuration only (no object is read or written) and prints PASS/FAIL per check, never an ARN, an account
# id or a value. Exit 0 when every check passes, 1 otherwise. Needs: aws (v2), jq.
#
# FAIL CLOSED: a check passes only on an explicit "ok" from data it could read. An AWS call that fails (no right, no
# network, a throttle) fails its check; a listing that could not be read never counts as an empty one, so no loop runs
# over nothing and passes. Proven with a stub `aws`: scripts/privacy-ledger/test/verify-sh.test.ts.
set -uo pipefail
BUCKET="${CELLR_PRIVACY_LEDGER_BUCKET:?set CELLR_PRIVACY_LEDGER_BUCKET}"
WRITE_ROLE="${PRL_WRITE_ROLE_NAME:-cellr-privacy-ledger-write}"
READ_ROLE="${PRL_READ_ROLE_NAME:-cellr-privacy-ledger-owner-read}"
failed=0

# Each check runs in a subshell with errexit (inherited by every command substitution in it), as a plain assignment (never inside an `if`, where bash ignores errexit
# in everything the condition runs): any failing command, an AWS call or jq on what it cannot read, ends it without
# "ok". Its stderr is not shown (it can carry ARNs and account ids).
check() { # name, function that prints "ok" when it holds
  local name="$1" out rc
  shift
  out="$( (set -eo pipefail; shopt -s inherit_errexit; "$@") 2>/dev/null)"
  rc=$?
  if [ "$rc" = 0 ] && [ "$out" = ok ]; then
    echo "PASS  $name"
  else
    echo "FAIL  $name"
    failed=1
  fi
}
# One AWS call: its JSON, or a failure (a non-zero exit, or no output at all).
awsj() {
  local o
  o="$(aws "$@" --output json)" || return 1
  [ -n "$o" ] || return 1
  printf '%s\n' "$o"
}
# Prints ok when the jq condition holds for the JSON on stdin; fails on JSON it cannot read or a condition it cannot
# evaluate.
holds() { jq -er "if ($1) then \"ok\" else \"no\" end"; }
s3is() { # s3api operation, condition
  local j
  j="$(awsj s3api "$1" --bucket "$BUCKET")"
  holds "$2" <<<"$j"
}
trust_of() { # role name -> its trust policy as JSON
  local j
  j="$(awsj iam get-role --role-name "$1")"
  jq -e '.Role.AssumeRolePolicyDocument | if type == "string" then fromjson else . end' <<<"$j"
}

c_region() {
  local j
  j="$(awsj s3api get-bucket-location --bucket "$BUCKET")"
  holds '.LocationConstraint // "" | startswith("eu-")' <<<"$j"
}
c_versioning() { s3is get-bucket-versioning '.Status == "Enabled"'; }
c_lock() {
  s3is get-object-lock-configuration '.ObjectLockConfiguration.ObjectLockEnabled == "Enabled" and .ObjectLockConfiguration.Rule.DefaultRetention.Mode == "COMPLIANCE" and .ObjectLockConfiguration.Rule.DefaultRetention.Days == 42'
}
c_sse() { s3is get-bucket-encryption '[.ServerSideEncryptionConfiguration.Rules[].ApplyServerSideEncryptionByDefault.SSEAlgorithm] == ["AES256"]'; }
c_public() { s3is get-public-access-block '.PublicAccessBlockConfiguration | .BlockPublicAcls and .BlockPublicPolicy and .IgnorePublicAcls and .RestrictPublicBuckets'; }
c_lifecycle() { s3is get-bucket-lifecycle-configuration '[.Rules[] | select(.Status == "Enabled") | .Expiration.Days // empty] | length > 0 and all(. >= 43)'; }
c_policy() {
  local j p
  j="$(awsj s3api get-bucket-policy --bucket "$BUCKET")"
  p="$(jq -e '.Policy | fromjson' <<<"$j")"
  # each Deny applies to everyone (Principal "*") and covers what it must: the bucket and its objects for TLS and the
  # deletes, the objects for write-once (a Deny for one principal, or on another resource, protects nothing here)
  jq -er --arg b "arn:aws:s3:::$BUCKET" '
    def list: if type == "array" then . else [.] end;
    def everyone: .Principal == "*" or (.Principal | type == "object" and (.AWS // null | list) == ["*"]);
    def covers($r): (.Resource // [] | list) as $l | ($l | index($r) != null) or ($l | index("*") != null);
    def deny: .Effect == "Deny" and everyone;
    if ([.Statement[] | select(deny and (.Condition.Bool["aws:SecureTransport"] // "") == "false"
                                and covers($b) and covers($b + "/*"))] | length > 0)
       and ([.Statement[] | select(deny and .Action == "s3:PutObject"
                                   and (.Condition.Null["s3:if-none-match"] // "") == "true" and covers($b + "/*"))]
            | length > 0)
       and ([.Statement[] | select(deny and covers($b + "/*") and (.Condition == null)
                                   and (.Action | list | index("s3:DeleteObject") != null
                                        and index("s3:DeleteObjectVersion") != null))] | length > 0)
    then "ok" else "no" end' <<<"$p"
}
c_write_trust() {
  local t
  t="$(trust_of "$WRITE_ROLE")"
  # one statement: Vercel's OIDC provider of one team, StringEquals only, its audience exactly https://vercel.com/<team>
  # and its subject that team's project in Production (no wildcard)
  # shellcheck disable=SC2016  # $s and $t are jq's
  holds '.Statement | length == 1 and (.[0] as $s
    | ($s.Principal.Federated // "" | capture(":oidc-provider/oidc\\.vercel\\.com/(?<t>[A-Za-z0-9_-]+)$").t) as $t
    | $s.Effect == "Allow" and $s.Action == "sts:AssumeRoleWithWebIdentity"
      and ($s.Condition | keys) == ["StringEquals"]
      and ($s.Condition.StringEquals | keys | sort) == (["oidc.vercel.com/\($t):aud", "oidc.vercel.com/\($t):sub"] | sort)
      and $s.Condition.StringEquals["oidc.vercel.com/\($t):aud"] == "https://vercel.com/\($t)"
      and ($s.Condition.StringEquals["oidc.vercel.com/\($t):sub"] | type == "string"
           and startswith("owner:\($t):project:") and endswith(":environment:production") and (contains("*") | not)))' <<<"$t"
}
c_write_rights() {
  local attached names list p doc verdict
  attached="$(awsj iam list-attached-role-policies --role-name "$WRITE_ROLE")"
  verdict="$(holds '.AttachedPolicies | type == "array" and length == 0' <<<"$attached")"
  [ "$verdict" = ok ] || { echo no; return 0; }
  names="$(awsj iam list-role-policies --role-name "$WRITE_ROLE")"
  # the template gives the role one inline policy: none (or a list that is not one) is not as required
  list="$(jq -er '.PolicyNames | if type == "array" and length > 0 then .[] else error("no inline policy") end' <<<"$names")"
  while IFS= read -r p; do
    doc="$(awsj iam get-role-policy --role-name "$WRITE_ROLE" --policy-name "$p")"
    verdict="$(holds '[.PolicyDocument | (if type == "string" then fromjson else . end) | .Statement[] | select(.Effect == "Allow") | .Action | if type == "array" then .[] else . end] | (length > 0) and (any(test("Delete|\\*|Retention|LegalHold|Bypass")) | not)' <<<"$doc")"
    [ "$verdict" = ok ] || { echo no; return 0; }
  done <<<"$list"
  echo ok
}
c_read_mfa() {
  local t
  t="$(trust_of "$READ_ROLE")"
  # every Allow: MFA, and only IAM users as principals (never the account root, which any of its principals can be
  # delegated from, nor "*")
  holds '([.Statement[] | select(.Effect == "Allow")] | length > 0) and all(.Statement[]; .Effect != "Allow" or (
    (.Condition.Bool["aws:MultiFactorAuthPresent"] // "") == "true"
    and (.Principal | type == "object" and keys == ["AWS"])
    and (.Principal.AWS | (if type == "array" then . else [.] end) | length > 0
         and all(.[]; type == "string" and test("^arn:aws:iam::[0-9]{12}:user/[A-Za-z0-9+=,.@_/-]+$")))))' <<<"$t"
}
c_no_keys() {
  local users list u keys verdict
  users="$(awsj iam list-users)"
  # an account with no IAM user has no key either, but only when the listing itself was read
  jq -e '.Users | type == "array"' <<<"$users" >/dev/null
  list="$(jq -r '.Users[].UserName' <<<"$users")"
  while IFS= read -r u; do
    [ -n "$u" ] || continue
    keys="$(awsj iam list-access-keys --user-name "$u")"
    # any key, active or not: an inactive key can be switched on again
    verdict="$(holds '.AccessKeyMetadata | type == "array" and length == 0' <<<"$keys")"
    [ "$verdict" = ok ] || { echo no; return 0; }
  done <<<"$list"
  echo ok
}

check "bucket in an EU region" c_region
check "versioning enabled" c_versioning
check "Object Lock: compliance mode, 42 days" c_lock
check "SSE-S3, not KMS (the seals hash MD5 ETags)" c_sse
check "no public access" c_public
check "lifecycle: expiry after the retention, never before" c_lifecycle
check "policy: TLS only, write-once (If-None-Match), no deletes" c_policy
check "write role: only Vercel OIDC, Production of one project" c_write_trust
check "write role: no managed policies, no delete or wildcard rights" c_write_rights
check "owner read role: IAM users only, MFA required" c_read_mfa
check "no IAM user in the account has an access key (no static keys)" c_no_keys

if [ "$failed" = 0 ]; then echo "RESULT: VERIFIED"; else echo "RESULT: NOT AS REQUIRED (see FAIL above; nothing was changed)"; fi
exit "$failed"
