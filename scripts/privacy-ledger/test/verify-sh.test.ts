// infra/privacy-ledger/verify.sh fails closed: against a stub `aws` on PATH (fixtures shaped as the template deploys
// them), every check passes only on data it could read; any AWS call that fails, or answers nothing, fails its check
// and the run. Never touches AWS. Needs bash and jq (as verify.sh does).
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const VERIFY = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../infra/privacy-ledger/verify.sh",
);
const WRITE = "cellr-privacy-ledger-write";
const READ = "cellr-privacy-ledger-owner-read";
const ACCOUNT = "111122223333"; // AWS's documentation example account

// `aws <service> <operation> … [--role-name R] …` answers the fixture "<service>.<operation>[.R]"; a fixture of null
// fails the call as the CLI does (a message on stderr, exit 254); "" answers nothing.
const STUB = `#!/usr/bin/env bash
key="$1.$2"
prev=""
for a in "$@"; do
  if [ "$prev" = "--role-name" ]; then key="$key.$a"; fi
  prev="$a"
done
f="$AWS_STUB_DIR/$key"
if [ -f "$f.fail" ]; then echo "An error occurred (AccessDenied) when calling $2" >&2; exit 254; fi
if [ -f "$f.json" ]; then cat "$f.json"; exit 0; fi
echo "stub: no fixture for $key" >&2
exit 255
`;

const policy = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "TlsOnly",
      Effect: "Deny",
      Principal: "*",
      Action: "s3:*",
      Condition: { Bool: { "aws:SecureTransport": "false" } },
    },
    {
      Sid: "WriteOnceOnly",
      Effect: "Deny",
      Principal: "*",
      Action: "s3:PutObject",
      Condition: { Null: { "s3:if-none-match": "true" } },
    },
    {
      Sid: "NoDeletesNoRetentionChanges",
      Effect: "Deny",
      Principal: "*",
      Action: [
        "s3:DeleteObject",
        "s3:DeleteObjectVersion",
        "s3:PutObjectRetention",
        "s3:PutObjectLegalHold",
        "s3:BypassGovernanceRetention",
      ],
    },
  ],
};
const GOOD: Record<string, unknown> = {
  "s3api.get-bucket-location": { LocationConstraint: "eu-north-1" },
  "s3api.get-bucket-versioning": { Status: "Enabled" },
  "s3api.get-object-lock-configuration": {
    ObjectLockConfiguration: {
      ObjectLockEnabled: "Enabled",
      Rule: { DefaultRetention: { Mode: "COMPLIANCE", Days: 42 } },
    },
  },
  "s3api.get-bucket-encryption": {
    ServerSideEncryptionConfiguration: {
      Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }],
    },
  },
  "s3api.get-public-access-block": {
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    },
  },
  "s3api.get-bucket-lifecycle-configuration": {
    Rules: [
      { ID: "expire-after-retention", Status: "Enabled", Expiration: { Days: 43 } },
      {
        ID: "clear-expired-markers",
        Status: "Enabled",
        Expiration: { ExpiredObjectDeleteMarker: true },
      },
    ],
  },
  "s3api.get-bucket-policy": { Policy: JSON.stringify(policy) },
  [`iam.get-role.${WRITE}`]: {
    Role: {
      AssumeRolePolicyDocument: {
        Statement: [
          {
            Effect: "Allow",
            Principal: { Federated: `arn:aws:iam::${ACCOUNT}:oidc-provider/oidc.vercel.com/team` },
            Action: "sts:AssumeRoleWithWebIdentity",
            Condition: {
              StringEquals: {
                "oidc.vercel.com/team:aud": "https://vercel.com/team",
                "oidc.vercel.com/team:sub": "owner:team:project:app:environment:production",
              },
            },
          },
        ],
      },
    },
  },
  [`iam.list-attached-role-policies.${WRITE}`]: { AttachedPolicies: [] },
  [`iam.list-role-policies.${WRITE}`]: { PolicyNames: ["ledger-write"] },
  [`iam.get-role-policy.${WRITE}`]: {
    PolicyName: "ledger-write",
    PolicyDocument: {
      Statement: [
        { Effect: "Allow", Action: "s3:PutObject" },
        { Effect: "Deny", Action: "s3:PutObject" },
        { Effect: "Allow", Action: "s3:ListBucket" },
        { Effect: "Allow", Action: "s3:GetObject" },
      ],
    },
  },
  [`iam.get-role.${READ}`]: {
    Role: {
      AssumeRolePolicyDocument: {
        Statement: [
          {
            Effect: "Allow",
            Principal: { AWS: `arn:aws:iam::${ACCOUNT}:user/owner` },
            Action: "sts:AssumeRole",
            Condition: { Bool: { "aws:MultiFactorAuthPresent": "true" } },
          },
        ],
      },
    },
  },
  "iam.list-users": { Users: [{ UserName: "owner" }] },
  "iam.list-access-keys": { AccessKeyMetadata: [] },
};

/** Which check each AWS call feeds. */
const CHECK_OF: Record<string, string> = {
  "s3api.get-bucket-location": "bucket in an EU region",
  "s3api.get-bucket-versioning": "versioning enabled",
  "s3api.get-object-lock-configuration": "Object Lock: compliance mode, 42 days",
  "s3api.get-bucket-encryption": "SSE-S3, not KMS",
  "s3api.get-public-access-block": "no public access",
  "s3api.get-bucket-lifecycle-configuration": "lifecycle: expiry after the retention",
  "s3api.get-bucket-policy": "policy: TLS only",
  [`iam.get-role.${WRITE}`]: "write role: only Vercel OIDC",
  [`iam.list-attached-role-policies.${WRITE}`]: "write role: no managed policies",
  [`iam.list-role-policies.${WRITE}`]: "write role: no managed policies",
  [`iam.get-role-policy.${WRITE}`]: "write role: no managed policies",
  [`iam.get-role.${READ}`]: "owner read role: MFA required",
  "iam.list-users": "no IAM user in the account has an access key",
  "iam.list-access-keys": "no IAM user in the account has an access key",
};

let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
});

/** Runs verify.sh with the good fixtures, changed by `change` (null: that call fails; a string: its raw answer). */
function verify(change: Record<string, unknown> = {}) {
  dir = mkdtempSync(path.join(tmpdir(), "prl-verify-"));
  const bin = path.join(dir, "bin");
  const fx = path.join(dir, "fixtures");
  for (const d of [bin, fx]) rmSync(d, { recursive: true, force: true });
  spawnSync("mkdir", ["-p", bin, fx]);
  writeFileSync(path.join(bin, "aws"), STUB);
  chmodSync(path.join(bin, "aws"), 0o755);
  for (const [key, value] of Object.entries({ ...GOOD, ...change })) {
    if (value === null) writeFileSync(path.join(fx, `${key}.fail`), "");
    else
      writeFileSync(
        path.join(fx, `${key}.json`),
        typeof value === "string" ? value : JSON.stringify(value),
      );
  }
  const r = spawnSync("bash", [VERIFY], {
    env: {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      HOME: dir,
      AWS_STUB_DIR: fx,
      CELLR_PRIVACY_LEDGER_BUCKET: "prl-test-bucket",
    },
    encoding: "utf8",
    timeout: 60_000,
  });
  const failed = r.stdout
    .split("\n")
    .filter((l) => l.startsWith("FAIL"))
    .map((l) => l.slice(6));
  return { code: r.status, out: r.stdout, failed };
}

describe("infra/privacy-ledger/verify.sh fails closed (stub aws)", () => {
  it("the template's configuration: every check passes", () => {
    const r = verify();
    expect(r.failed, r.out).toEqual([]);
    expect(r.out.match(/^PASS/gm)).toHaveLength(11);
    expect(r.out).toMatch(/RESULT: VERIFIED/);
    expect(r.code).toBe(0);
  });

  for (const [call, check] of Object.entries(CHECK_OF)) {
    it(`a failing ${call} fails "${check}" and the run`, () => {
      const r = verify({ [call]: null });
      expect(r.code, r.out).toBe(1);
      expect(r.out).toMatch(/RESULT: NOT AS REQUIRED/);
      expect(r.failed.some((f) => f.startsWith(check))).toBe(true);
      expect(r.failed).toHaveLength(1);
    });
    it(`${call} answering nothing fails "${check}"`, () => {
      const r = verify({ [call]: "" });
      expect(r.code, r.out).toBe(1);
      expect(r.failed.some((f) => f.startsWith(check))).toBe(true);
    });
  }

  it("the owner read role without iam:ListUsers: the no-static-keys check fails, never passes on an empty loop", () => {
    const r = verify({ "iam.list-users": null });
    expect(r.failed).toEqual(["no IAM user in the account has an access key (no static keys)"]);
  });

  it("an access key, even an inactive one, fails", () => {
    const r = verify({
      "iam.list-access-keys": { AccessKeyMetadata: [{ Status: "Inactive", AccessKeyId: "x" }] },
    });
    expect(r.failed).toEqual(["no IAM user in the account has an access key (no static keys)"]);
  });

  it("an account whose user listing was read and is empty has no key", () => {
    const r = verify({ "iam.list-users": { Users: [] }, "iam.list-access-keys": null });
    expect(r.failed, r.out).toEqual([]);
  });

  it("a write role without any inline policy, or with a wildcard right, fails", () => {
    expect(verify({ [`iam.list-role-policies.${WRITE}`]: { PolicyNames: [] } }).failed).toEqual([
      "write role: no managed policies, no delete or wildcard rights",
    ]);
    expect(
      verify({
        [`iam.get-role-policy.${WRITE}`]: {
          PolicyDocument: { Statement: [{ Effect: "Allow", Action: "s3:*" }] },
        },
      }).failed,
    ).toEqual(["write role: no managed policies, no delete or wildcard rights"]);
  });

  it("a read role trust without MFA fails", () => {
    const r = verify({
      [`iam.get-role.${READ}`]: {
        Role: {
          AssumeRolePolicyDocument: {
            Statement: [{ Effect: "Allow", Principal: { AWS: "x" }, Action: "sts:AssumeRole" }],
          },
        },
      },
    });
    expect(r.failed).toEqual(["owner read role: MFA required"]);
  });

  it("prints no ARN or account id, also when a call fails", () => {
    const all = [verify().out, verify({ [`iam.get-role.${READ}`]: null }).out].join("\n");
    expect(all).not.toContain(ACCOUNT);
    expect(all).not.toMatch(/arn:/);
    expect(all).not.toMatch(/AccessDenied/);
  });
});
