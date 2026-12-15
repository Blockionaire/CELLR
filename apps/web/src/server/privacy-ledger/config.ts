import "server-only";
import { KeyringError, parseKeyring, type Keyring } from "@cellr/domain";

/**
 * The Privacy Recovery Ledger's configuration (ADR: docs/sprints/privacy-recovery-ledger/ADR-001-privacy-recovery-ledger.md).
 * Names only; the values live in Vercel (Production) and are never in the repository.
 *
 *  CELLR_PRIVACY_LEDGER            "on" switches it on. Anything else: inert (nothing is written, nothing is refused).
 *  CELLR_PRIVACY_LEDGER_KEYS       the HMAC keyring: `kid:base64(32 bytes)[,kid:…]`, the first one active. Sensitive.
 *  CELLR_PRIVACY_LEDGER_BUCKET     the S3 bucket (Object Lock, compliance mode, 42 days).
 *  CELLR_PRIVACY_LEDGER_REGION     its AWS region (an EU one).
 *  CELLR_PRIVACY_LEDGER_ROLE_ARN   the write-only IAM role the app assumes with its Vercel OIDC token.
 *  CELLR_PRIVACY_LEDGER_ENDPOINT   local tests only: an S3-compatible endpoint (MinIO). Never set on Vercel.
 *  CELLR_PRIVACY_LEDGER_TEST_ACCESS_KEY_ID / _TEST_SECRET_ACCESS_KEY   local tests only, with the endpoint above.
 *
 * Static keys are refused on any Vercel deployment (VERCEL is set there): the app authenticates to AWS only through
 * Vercel's OIDC federation, so no long-lived AWS key sits in Vercel.
 */

export type LedgerProblem =
  | "keys_missing"
  | "keys_invalid"
  | "bucket_missing"
  | "region_missing"
  | "credentials_missing"
  | "static_keys_refused";

export interface LedgerConfig {
  enabled: boolean;
  /** Why an enabled ledger cannot be used: every destructive privacy action is then refused (fail closed). */
  problem: LedgerProblem | null;
  keyring: Keyring | null;
  bucket: string;
  region: string;
  endpoint: string | null;
  roleArn: string | null;
  staticCredentials: { accessKeyId: string; secretAccessKey: string } | null;
}

type Env = Record<string, string | undefined>;
const clean = (v: string | undefined) => v?.trim() || null;

export function ledgerConfigIn(env: Env): LedgerConfig {
  const enabled = clean(env.CELLR_PRIVACY_LEDGER) === "on";
  const bucket = clean(env.CELLR_PRIVACY_LEDGER_BUCKET) ?? "";
  const region = clean(env.CELLR_PRIVACY_LEDGER_REGION) ?? "";
  const endpoint = clean(env.CELLR_PRIVACY_LEDGER_ENDPOINT);
  const roleArn = clean(env.CELLR_PRIVACY_LEDGER_ROLE_ARN);
  const accessKeyId = clean(env.CELLR_PRIVACY_LEDGER_TEST_ACCESS_KEY_ID);
  const secretAccessKey = clean(env.CELLR_PRIVACY_LEDGER_TEST_SECRET_ACCESS_KEY);
  const onVercel = Boolean(clean(env.VERCEL));
  let keyring: Keyring | null = null;
  let problem: LedgerProblem | null = null;
  try {
    keyring = parseKeyring(env.CELLR_PRIVACY_LEDGER_KEYS);
  } catch (e) {
    problem = e instanceof KeyringError && e.reason === "missing" ? "keys_missing" : "keys_invalid";
  }
  const staticAllowed = !onVercel && endpoint !== null;
  if (!problem && !bucket) problem = "bucket_missing";
  if (!problem && !region) problem = "region_missing";
  if (!problem && (accessKeyId || secretAccessKey) && !staticAllowed)
    problem = "static_keys_refused";
  if (!problem && !roleArn && !(staticAllowed && accessKeyId && secretAccessKey))
    problem = "credentials_missing";
  return {
    enabled,
    problem: enabled ? problem : null,
    keyring,
    bucket,
    region,
    endpoint,
    roleArn,
    staticCredentials:
      staticAllowed && accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : null,
  };
}
