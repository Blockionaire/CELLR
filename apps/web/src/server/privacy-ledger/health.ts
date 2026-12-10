import "server-only";
import { dayOf, daysBetween, parseKey } from "@cellr/domain";
import { readLedgerStatus, type LedgerStatus } from "@/server/privileged/privacy-ledger";
import { privacyLedgerConfig, privacyLedgerStore } from "./index";

/** What the health probe `privacy.ledger` reads: aggregates and booleans only. */
export interface LedgerProbe {
  enabled: boolean;
  configOk: boolean;
  /** The bucket answered a listing (null: not asked, the configuration is incomplete). */
  reachable: boolean | null;
  /** Days since the newest seal (null: no seal yet, or not reachable). */
  lastSealAgeDays: number | null;
  status: LedgerStatus | null;
}

export async function readLedgerProbe(now: Date): Promise<LedgerProbe> {
  const config = privacyLedgerConfig();
  if (!config.enabled)
    return { enabled: false, configOk: true, reachable: null, lastSealAgeDays: null, status: null };
  const store = privacyLedgerStore();
  const [listing, status] = await Promise.all([
    store ? store.list("v1/seal/").catch(() => null) : Promise.resolve(null),
    readLedgerStatus(),
  ]);
  const days = (listing?.objects ?? [])
    .map((o) => parseKey(o.key))
    .flatMap((k) => (k?.type === "seal" ? [k.day] : []))
    .sort();
  const last = days.at(-1);
  return {
    enabled: true,
    configOk: config.problem === null,
    reachable: store ? listing !== null : null,
    lastSealAgeDays: last ? daysBetween(last, dayOf(now)) : null,
    status,
  };
}
