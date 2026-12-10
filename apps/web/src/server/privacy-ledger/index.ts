import "server-only";
import { after } from "next/server";
import { logError } from "@/server/log";
import {
  deferredDeletions,
  ledgerDb,
  markGateVerified,
  readLedgerGate,
  relayDb,
} from "@/server/privileged/privacy-ledger";
import { runDeferredDeletion } from "@/server/privileged/privacy-ledger-deferred";
import type { LedgerConfig } from "./config";
import { getLedgerConfig } from "./settings";
import { cachedGate, checkGate, type GateState } from "./gate";
import { readLedgerHeldPublic } from "./held";
import { createPrivacyLedger, guardOf, type Guard, type PrivacyLedger } from "./ledger";
import { relayOnce, type RelayResult } from "./relay";
import { getVercelOidcTokenEnv } from "@/server/env";
import {
  createS3Store,
  oidcCredentials,
  staticCredentials,
  vercelOidcToken,
  type LedgerStore,
} from "./s3";

/**
 * The Privacy Recovery Ledger, wired (ADR: docs/sprints/privacy-recovery-ledger/ADR-001-privacy-recovery-ledger.md).
 * One per server process: the configuration is read once, the AWS session is cached until it nearly expires.
 * Inert unless CELLR_PRIVACY_LEDGER is "on".
 */

const TIMEOUT_MS = 3000;
let built: { config: LedgerConfig; store: LedgerStore | null; ledger: PrivacyLedger } | null = null;

function storeFor(config: LedgerConfig): LedgerStore | null {
  if (!config.enabled || config.problem) return null;
  const credentials = config.staticCredentials
    ? staticCredentials(config.staticCredentials)
    : config.roleArn
      ? oidcCredentials({
          roleArn: config.roleArn,
          region: config.region,
          fetch,
          token: () => vercelOidcToken(getVercelOidcTokenEnv()),
          timeoutMs: TIMEOUT_MS,
        })
      : null;
  if (!credentials) return null;
  return createS3Store({
    bucket: config.bucket,
    region: config.region,
    endpoint: config.endpoint,
    credentials,
    fetch,
    timeoutMs: TIMEOUT_MS,
  });
}

function build() {
  if (built) return built;
  const config = getLedgerConfig();
  const store = storeFor(config);
  const ledger = createPrivacyLedger({
    config,
    store,
    db: ledgerDb,
    later: (work) => after(work),
    relay: () => runRelay(),
    log: (event, error) => logError(event, error),
  });
  built = { config, store, ledger };
  return built;
}

export const getPrivacyLedger = (): PrivacyLedger => build().ledger;
/** The guard services take: authorize in the ledger, then run. A no-op while the ledger is off. */
export const privacyGuard = (): Guard => guardOf(getPrivacyLedger());
export const privacyLedgerConfig = (): LedgerConfig => build().config;
export const privacyLedgerStore = (): LedgerStore | null => build().store;

export interface RelayRun extends RelayResult {
  deferred: { done: number; blocked: number; failed: number };
}

/**
 * One relay pass, then (only when the ledger answered) the deletion requests that waited for it. Throws when the
 * ledger is off or misconfigured, so the cron reports it.
 */
export async function runRelay(): Promise<RelayRun> {
  const { config, store, ledger } = build();
  if (!config.enabled) throw new Error("privacy ledger is off");
  if (config.problem || !store || !config.keyring)
    throw new Error(`privacy ledger: ${config.problem ?? "no store"}`);
  const result = await relayOnce({
    keyring: config.keyring,
    store,
    db: relayDb,
    now: () => new Date(),
    log: (event, error) => logError(event, error),
  });
  const deferred = { done: 0, blocked: 0, failed: 0 };
  if (result.failedToShip === 0) {
    for (const userId of await deferredDeletions.due(5)) {
      const outcome = await runDeferredDeletion(userId, guardOf(ledger)).catch((e) => {
        logError("privacy_ledger_deferred_failed", e);
        return "failed" as const;
      });
      deferred[outcome]++;
      if (outcome !== "done") await deferredDeletions.attempt(userId, outcome === "blocked");
    }
  }
  return { ...result, deferred };
}

let gate: (() => Promise<GateState>) | null = null;

/**
 * Is this deployment allowed to serve? Closed while a restored database is held, while the ledger shows deletions it
 * does not know or a seal that does not verify, and while the ledger cannot be read unless the database was verified
 * open within the last day or the owner's override is active (gate.ts). Open in degraded mode when the service-role
 * read fails but the publishable-key fallback says the database is not held (destructive actions refuse anyway: they
 * need the service role); closed when it says held or cannot answer. Open when the ledger is off.
 * Cached ten minutes per process; checked on the first request of a fresh instance.
 */
export async function privacyGate(): Promise<GateState> {
  const { config, store } = build();
  if (!config.enabled) return { open: true, reason: "off" };
  const log = (event: string, error: unknown) => logError(event, error);
  gate ??= cachedGate(
    () =>
      checkGate({
        keyring: config.keyring,
        store,
        db: { read: readLedgerGate, verified: markGateVerified, held: readLedgerHeldPublic },
        now: () => new Date(),
        log,
      }),
    Date.now,
    log,
  );
  return gate();
}
