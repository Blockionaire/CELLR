import "server-only";
import { randomUUID } from "node:crypto";
import {
  DomainError,
  PRL_AUTH_TTL_DAYS,
  addDays,
  dayOf,
  recordKey,
  serializeRecord,
  signRecord,
  subjectOf,
  type Keyring,
  type PrlAuth,
  type PrlKind,
  type PrlOrigin,
  type UnsignedRecord,
} from "@cellr/domain";
import type { LedgerConfig } from "./config";
import type { LedgerStore } from "./s3";

/**
 * THE WRITE PATH. Before a destructive privacy action runs, in this order: every intent is written to the ledger
 * (write-once), every intent is noted in the database, and only then every authorization is written. Only then does
 * the action run. An authorization is therefore never in the ledger for an action the database does not know, and an
 * intent without its authorization is never applied by a restore. When any step fails, the action is refused with
 * "try again later", NOTHING is deleted (fail closed), and a cancellation (reason `error`) is written, best effort, for
 * every action of the request. After the action, the relay turns the database's own record of the deletion into the
 * commit (relay.ts); if the deletion never reaches the database, the relay writes the failure after 15 minutes. The
 * app itself writes a cancellation only when it knows nothing ran.
 *
 * What a person sees when this refuses: TRY_LATER, "nothing was changed". Reading, exporting and everything else that
 * deletes nothing keeps working.
 */

export interface ActionSpec {
  kind: PrlKind;
  /** The subject's fields (PRL_FIELDS order). They are hashed here and never leave the app. */
  fields: readonly string[];
  auth: PrlAuth;
  outcome?: "author" | "moderator";
  origin?: Extract<PrlOrigin, "app" | "deferred">;
}

export interface LedgerDb {
  pend(actionId: string, kind: PrlKind, subject: string, auth: PrlAuth): Promise<void>;
  close(actionId: string): Promise<void>;
}

export interface Authorized {
  readonly actionIds: readonly string[];
  /** The action ran (or was attempted): ask the relay to look at the database now. */
  done(): void;
  /** Nothing ran: written as a cancellation, so the relay will not wait for it. */
  cancel(reason: "withdrawn" | "precondition"): Promise<void>;
}

export interface PrivacyLedger {
  readonly enabled: boolean;
  authorize(specs: readonly ActionSpec[]): Promise<Authorized>;
}

export const TRY_LATER_MESSAGE =
  "This can't be done right now, and nothing was deleted. Please try again later.";
export const tryLater = (cause?: unknown) =>
  new DomainError("TRY_LATER", TRY_LATER_MESSAGE, { retryable: true, cause });

const NOTHING: Authorized = { actionIds: [], done() {}, async cancel() {} };

export interface LedgerDeps {
  config: LedgerConfig;
  store: LedgerStore | null;
  db: LedgerDb | null;
  now?: () => Date;
  /** Runs work after the response (next/server `after`); tests run it at once. */
  later?: (work: () => Promise<unknown>) => void;
  /** One relay pass (relay.ts), started after an action. */
  relay?: () => Promise<unknown>;
  log?: (event: string, error: unknown) => void;
}

export function createPrivacyLedger(deps: LedgerDeps): PrivacyLedger {
  const { config } = deps;
  const now = deps.now ?? (() => new Date());
  if (!config.enabled) return { enabled: false, authorize: async () => NOTHING };

  const keyOf = (keyring: Keyring) => keyring.keys.get(keyring.active)!;

  return {
    enabled: true,
    async authorize(specs) {
      if (config.problem || !config.keyring || !deps.store || !deps.db)
        throw tryLater(config.problem ?? "not_configured");
      const key = keyOf(config.keyring);
      const day = dayOf(now());
      const store = deps.store;
      const db = deps.db;
      const actions = specs.map((spec) => {
        const id = randomUUID();
        const subject = subjectOf(key, spec.kind, spec.fields);
        const base = { v: 1, kid: key.kid, id, day } as const;
        const intent = signRecord(key, {
          ...base,
          phase: "intent",
          kind: spec.kind,
          subject,
          origin: spec.origin ?? "app",
          ...(spec.outcome ? { outcome: spec.outcome } : {}),
        } as UnsignedRecord);
        const authorization = signRecord(key, {
          ...base,
          phase: "authorization",
          auth: spec.auth,
          exp: addDays(day, PRL_AUTH_TTL_DAYS),
        } as UnsignedRecord);
        return { id, spec, subject, intent, authorization };
      });
      const ids = actions.map((a) => a.id);
      const put = (r: ReturnType<typeof signRecord>) =>
        store.putIfAbsent(recordKey(r), serializeRecord(r));
      /**
       * A cancellation for every action, one by one. Its database intent is closed only once the cancellation is in
       * the ledger: when the ledger refuses it, the intent stays open and the relay writes its failure after the
       * timeout. Never applied either way.
       */
      const cancelAll = async (reason: "withdrawn" | "precondition" | "error") => {
        for (const id of ids) {
          const r = signRecord(key, {
            v: 1,
            kid: key.kid,
            id,
            day: dayOf(now()),
            phase: "cancellation",
            reason,
          });
          try {
            await put(r);
            await db.close(id);
          } catch (e) {
            deps.log?.("privacy_ledger_cancel_failed", e);
          }
        }
      };
      try {
        // 1. every intent is in the ledger, 2. the database knows every one, 3. only then the authorizations
        await Promise.all(actions.map((a) => put(a.intent)));
        for (const a of actions) await db.pend(a.id, a.spec.kind, a.subject, a.spec.auth);
        await Promise.all(actions.map((a) => put(a.authorization)));
      } catch (e) {
        deps.log?.("privacy_ledger_refused", e);
        // nothing ran: whatever of this request did land is cancelled (an intent, or one with its authorization)
        await cancelAll("error");
        throw tryLater(e);
      }
      return {
        actionIds: ids,
        done() {
          if (deps.relay)
            (deps.later ?? ((w) => void w()))(() =>
              deps.relay!().catch((e) => deps.log?.("privacy_ledger_relay_failed", e)),
            );
        },
        cancel: cancelAll,
      };
    },
  };
}

/**
 * Authorizes, then runs. The relay is asked to look right after, whether `run` succeeded or threw: it decides from the
 * database what really happened (a commit when the deletion is there, a failure when it never comes).
 */
export async function guarded<T>(
  ledger: PrivacyLedger,
  specs: readonly ActionSpec[] | (() => Promise<readonly ActionSpec[]>),
  run: () => Promise<T>,
): Promise<T> {
  if (!ledger.enabled) return run();
  const list = typeof specs === "function" ? await specs() : specs;
  if (list.length === 0) return run();
  const authorized = await ledger.authorize(list);
  try {
    return await run();
  } catch (e) {
    // refused before anything was deleted (not theirs, not found, invalid): written as a cancellation, so a restore
    // never carries it out. Should something have been deleted all the same, the relay records that deletion as
    // its own (backstop), so it is never lost.
    if (e instanceof DomainError && REFUSED_BEFORE_DELETING.has(e.code))
      await authorized.cancel("precondition");
    throw e;
  } finally {
    authorized.done();
  }
}

const REFUSED_BEFORE_DELETING = new Set<string>([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION",
  "CONFLICT",
  "RATE_LIMITED",
]);

/** What a service gets: "run this after its privacy actions are in the ledger". Without a ledger it just runs. */
export type Guard = <T>(
  specs: readonly ActionSpec[] | (() => Promise<readonly ActionSpec[]>),
  run: () => Promise<T>,
) => Promise<T>;
export const guardOf =
  (ledger: PrivacyLedger): Guard =>
  (specs, run) =>
    guarded(ledger, specs, run);
export const unguarded: Guard = (_specs, run) => run();
