#!/usr/bin/env bash
# Read-only check of the privacy ledger's AWS side against what the code and docs/BACKUP-RECOVERY.md §7.6 rely on.
# Run by the owner, under the owner read role (it has exactly the read rights this needs), after every change:
#
#   CELLR_PRIVACY_LEDGER_BUCKET=<bucket> bash infra/privacy-ledger/verify.sh
#
# It reads configuration only (no object is read or written) and prints PASS/FAIL per check, never an ARN, an account
# id or a value. Exit 0 when every check passes, 1 otherwise. Needs: aws (v2), jq.
set -uo pipefail
BUCKET="${CELLR_PRIVACY_LEDGER_BUCKET:?set CELLR_PRIVACY_LEDGER_BUCKET}"
WRITE_ROLE="${PRL_WRITE_ROLE_NAME:-cellr-privacy-ledger-write}"
READ_ROLE="${PRL_READ_ROLE_NAME:-cellr-privacy-ledger-owner-read}"
failed=0
check() { # name, command that prints "ok" when it holds
  local name="$1"; shift
  if [ "$("$@" 2>/dev/null)" = ok ]; then echo "PASS  $name"; else echo "FAIL  $name"; failed=1; fi
}
s3() { aws s3api "$@" --bucket "$BUCKET" --output json; }
is() { jq -r "if ($1) then \"ok\" else \"no\" end"; }

check "bucket in an EU region" bash -c "aws s3api get-bucket-location --bucket '$BUCKET' --output json | jq -r 'if (.LocationConstraint // \"\" | startswith(\"eu-\")) then \"ok\" else \"no\" end'"
check "versioning enabled" bash -c "$(declare -f s3 is); s3 get-bucket-versioning | is '.Status == \"Enabled\"'"
check "Object Lock: compliance mode, 42 days" bash -c "$(declare -f s3 is); s3 get-object-lock-configuration | is '.ObjectLockConfiguration.ObjectLockEnabled == \"Enabled\" and .ObjectLockConfiguration.Rule.DefaultRetention.Mode == \"COMPLIANCE\" and .ObjectLockConfiguration.Rule.DefaultRetention.Days == 42'"
check "SSE-S3, not KMS (the seals hash MD5 ETags)" bash -c "$(declare -f s3 is); s3 get-bucket-encryption | is '[.ServerSideEncryptionConfiguration.Rules[].ApplyServerSideEncryptionByDefault.SSEAlgorithm] == [\"AES256\"]'"
check "no public access" bash -c "$(declare -f s3 is); s3 get-public-access-block | is '.PublicAccessBlockConfiguration | .BlockPublicAcls and .BlockPublicPolicy and .IgnorePublicAcls and .RestrictPublicBuckets'"
check "lifecycle: expiry after the retention, never before" bash -c "$(declare -f s3 is); s3 get-bucket-lifecycle-configuration | is '[.Rules[] | select(.Status == \"Enabled\") | .Expiration.Days // empty] | length > 0 and all(. >= 43)'"
check "policy: TLS only, write-once (If-None-Match), no deletes" bash -c "$(declare -f s3 is); s3 get-bucket-policy | jq -r '.Policy | fromjson' | is '([.Statement[] | select(.Effect == \"Deny\" and (.Condition.Bool[\"aws:SecureTransport\"] // \"\") == \"false\")] | length > 0) and ([.Statement[] | select(.Effect == \"Deny\" and .Action == \"s3:PutObject\" and (.Condition.Null[\"s3:if-none-match\"] // \"\") == \"true\")] | length > 0) and ([.Statement[] | select(.Effect == \"Deny\") | .Action | if type == \"array\" then .[] else . end] | index(\"s3:DeleteObjectVersion\") != null)'"
check "write role: only Vercel OIDC, Production of one project" bash -c "aws iam get-role --role-name '$WRITE_ROLE' --output json | jq -r '.Role.AssumeRolePolicyDocument | (if type == \"string\" then fromjson else . end) | .Statement | if (length == 1 and (.[0].Principal.Federated // \"\" | contains(\"oidc.vercel.com/\")) and .[0].Action == \"sts:AssumeRoleWithWebIdentity\" and ([.[0].Condition.StringEquals | to_entries[] | select(.key | endswith(\":sub\")) | .value | select(endswith(\":environment:production\") and (contains(\"*\") | not))] | length == 1)) then \"ok\" else \"no\" end'"
check "write role: no managed policies, no delete or wildcard rights" bash -c "
  [ \"\$(aws iam list-attached-role-policies --role-name '$WRITE_ROLE' --output json | jq '.AttachedPolicies | length')\" = 0 ] || exit 0
  for p in \$(aws iam list-role-policies --role-name '$WRITE_ROLE' --output json | jq -r '.PolicyNames[]'); do
    aws iam get-role-policy --role-name '$WRITE_ROLE' --policy-name \"\$p\" --output json |
      jq -e '[.PolicyDocument.Statement[] | select(.Effect == \"Allow\") | .Action | if type == \"array\" then .[] else . end] | any(test(\"Delete|\\\\*|Retention|LegalHold|Bypass\"))' >/dev/null && exit 0
  done
  echo ok"
check "owner read role: MFA required" bash -c "aws iam get-role --role-name '$READ_ROLE' --output json | jq -r '.Role.AssumeRolePolicyDocument | (if type == \"string\" then fromjson else . end) | if all(.Statement[]; .Effect != \"Allow\" or (.Condition.Bool[\"aws:MultiFactorAuthPresent\"] // \"\") == \"true\") then \"ok\" else \"no\" end'"
check "no IAM user in the account has an access key (no static keys)" bash -c "
  for u in \$(aws iam list-users --output json | jq -r '.Users[].UserName'); do
    [ \"\$(aws iam list-access-keys --user-name \"\$u\" --output json | jq '[.AccessKeyMetadata[] | select(.Status == \"Active\")] | length')\" = 0 ] || exit 0
  done
  echo ok"

if [ "$failed" = 0 ]; then echo "RESULT: VERIFIED"; else echo "RESULT: NOT AS REQUIRED (see FAIL above; nothing was changed)"; fi
exit "$failed"
