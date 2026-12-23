import { knownMessage, type AiConsentView, type Me } from "@cellr/domain";
import type { SecureStorage } from "../auth/token-store";
import { SignedOutError } from "../auth/tokens";
import { ApiError, type ApiClient } from "./client";

/**
 * THE PERSON'S AI CONSENT (WP3), as the server keeps it (packages/domain ai-consent.ts). Every consent change the
 * app sends is built here (`consentChangeBody`), and every refusal of one is read here (`consentRefusal`), so that a
 * change of the contract is a change of this file. Only the purpose `wine` is used: the Sommelier is not in v1.
 *
 * - `GET /me` answers `aiConsent: { wine, sommelier }`. Only the person sees it.
 *   Each view carries the database's consent `generation` (null: the server cannot record a choice yet; the app then
 *   says so and sends nothing).
 * - `PATCH /me` with `aiConsent` alone, strict (422 when another field comes with it). Both forms name `userId`, the
 *   account the screen was shown to:
 *   - `{ purpose, given: true, version, revision, generation, userId }` agrees to the text of `version` (the one
 *     shown), with the `revision` and `generation` of the view the person saw. 409 when that text is no longer the one
 *     asked for, when the record or the generation moved on since, when the server cannot keep it yet, or when the
 *     session is someone else's now.
 *   - `{ purpose, given: false, userId }` withdraws, always (also twice, also when nothing was given).
 *   Both answer the whole `Me` again.
 * - Every request says this build knows about consent (`x-cellr-ai-consent: 1`, api/client.ts `CONSENT_AWARE`).
 *
 * The text and its version come from the shared catalogue (the web's messages `aiConsent.wine`, copied by
 * `pnpm mobile:messages`): the screen shows that text and sends that version, never another one.
 */

/**
 * What the app knows of the person's consent to send label photos to the AI:
 * - `unknown`: the server sends no `aiConsent` at all, so it does not know consent yet (a server from before #294).
 *   Outside production builds the app then behaves as before WP3: photos are sent, with the notice of where they go.
 *   A production build never reads it so: there a missing `aiConsent` is `unreadable` (release gate,
 *   docs/mobile/STORE-SUBMISSION.md).
 * - `unreadable`: it sends something the app cannot read. Nothing is sent.
 * - `known`: the view.
 */
export type WineConsent =
  { kind: "unknown" } | { kind: "unreadable" } | { kind: "known"; view: AiConsentView };

const STATUSES: readonly string[] = ["none", "given", "withdrawn", "outdated"];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const stringOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === "string";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads one purpose's view, or null when it is not one (also when `current` and `status` disagree). */
export function readConsentView(value: unknown, purpose: "wine"): AiConsentView | null {
  if (!isRecord(value)) return null;
  const { current, status, version, givenAt, withdrawnAt, requiredVersion, revision, generation } =
    value;
  if (
    (value.purpose !== undefined && value.purpose !== purpose) ||
    typeof current !== "boolean" ||
    typeof status !== "string" ||
    !STATUSES.includes(status) ||
    !stringOrNull(version) ||
    !stringOrNull(givenAt) ||
    !stringOrNull(withdrawnAt) ||
    typeof requiredVersion !== "string" ||
    requiredVersion.length === 0 ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !(generation === null || (typeof generation === "string" && UUID.test(generation))) ||
    current !== (status === "given")
  )
    return null;
  return {
    purpose,
    current,
    status: status as AiConsentView["status"],
    version,
    givenAt,
    withdrawnAt,
    requiredVersion,
    revision,
    generation,
  };
}

/**
 * The wine consent in a `GET /me` (or `PATCH /me`) answer. `production`: a production build, where an answer
 * without `aiConsent` is no consent at all.
 */
export function wineConsentOf(me: Me, options: { production: boolean }): WineConsent {
  const all: unknown = me.aiConsent;
  if (all === undefined) return options.production ? { kind: "unreadable" } : { kind: "unknown" };
  if (!isRecord(all)) return { kind: "unreadable" };
  const view = readConsentView(all.wine, "wine");
  return view ? { kind: "known", view } : { kind: "unreadable" };
}

/**
 * Whether a label photo may be sent to be read: only with a current consent (the server decides what is current), or
 * when the server does not know consent yet. Never asked, withdrawn, outdated or unreadable: nothing is sent.
 */
export function mayReadLabels(consent: WineConsent): boolean {
  if (consent.kind === "unknown") return true;
  return consent.kind === "known" && consent.view.current;
}

/**
 * Whether the server asks for a text this app cannot show: then the app asks for an update, and never sends a
 * version it did not show.
 */
export const appTooOld = (view: AiConsentView, shownVersion: string): boolean =>
  view.requiredVersion !== shownVersion;

/** Whether a choice can be saved now: not while the server has no consent generation (it cannot record one yet). */
export const canSave = (view: AiConsentView): view is AiConsentView & { generation: string } =>
  view.generation !== null;

/** One consent change, as the person made it on screen. */
export type ConsentChange =
  /** Agree to the text of `version` (the one shown), with the `revision` and `generation` of the view seen. */
  { given: true; version: string; revision: number; generation: string } | { given: false };

/** The body of `PATCH /me` for a change: `aiConsent` alone, purpose `wine`, for the account `userId`. */
export function consentChangeBody(
  change: ConsentChange,
  userId: string,
): { aiConsent: Record<string, unknown> } {
  return change.given
    ? {
        aiConsent: {
          purpose: "wine",
          given: true,
          version: change.version,
          revision: change.revision,
          generation: change.generation,
          userId,
        },
      }
    : { aiConsent: { purpose: "wine", given: false, userId } };
}

/** For whom a change is made: the account the screen was shown to, in the session it was shown in. */
export interface ConsentAudience {
  userId: string;
  /** `api.generation()` when the screen read the consent it shows. */
  generation: number;
  /** Who is signed in now. */
  currentUser(): string | null;
}

/**
 * `PATCH /me { aiConsent }`. Sent once: never again by itself (after a 409 the person looks again and decides). Not
 * sent, and not answered, for anyone but the account the screen was shown to: another sign-in since (another
 * generation), another person signed in, or an answer about someone else all end in SignedOutError, which the write
 * runner drops.
 */
export async function changeConsent(
  api: ApiClient,
  change: ConsentChange,
  audience: ConsentAudience,
): Promise<Me> {
  const me = await api.patch<Me>("/me", consentChangeBody(change, audience.userId), {
    generation: audience.generation,
    beforeSend: () => {
      if (audience.currentUser() !== audience.userId) throw new SignedOutError();
    },
  });
  if (me.userId !== audience.userId) throw new SignedOutError();
  return me;
}

/**
 * Why the server refused a consent change or an AI step, if it was about consent: "changed" (the text changed),
 * "moved" (the record or the generation changed since the person looked), "notYet" (the server cannot keep it yet),
 * "otherPerson" (409 PERSON_CHANGED, by its code: the session is someone else's now, and what the app holds of the
 * person the screen showed is dropped),
 * "required" (403 CONSENT_REQUIRED). After any of them the consent is read again (never trusted from the cache), and
 * the person decides again; nothing is resent by itself.
 */
export type ConsentRefusal = "changed" | "moved" | "notYet" | "otherPerson" | "required";

export function consentRefusal(error: unknown): ConsentRefusal | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "CONSENT_REQUIRED") return "required";
  if (error.code === "PERSON_CHANGED") return "otherPerson";
  switch (knownMessage(error.serverMessage)) {
    case "aiConsentChanged":
      return "changed";
    case "aiConsentMoved":
      return "moved";
    case "aiConsentNotYet":
      return "notYet";
    default:
      // another 409 on a consent change: something moved; read it again
      return error.code === "CONFLICT" ? "moved" : null;
  }
}

/**
 * WITHDRAWALS THAT GOT NO ANSWER. A withdrawal may have reached the server although no answer came: until an answer
 * settles it, the app takes it that the person does NOT want photos sent, whatever an older `GET /me` says. Kept per
 * person, so another person on the phone never inherits it, and, with `storage`, in a Keychain item of its own as
 * well (a list of user ids, nothing else), so a restart does not forget it: the next start loads it before the gate
 * decides, and the first answer of `GET /me` that says consent is not current settles it (scan/consent-gate.ts,
 * `settleFromAnswers`). The item is wiped with everything else (wipe.ts).
 *
 * It is lifted only by a confirmed withdrawal (an answer to it, or a `GET /me` that says consent is not current) or a
 * successful new grant, never by a later failure, however certain. A Keychain item that cannot be read, or a write
 * that failed (retried before the gate decides), counts as unsure for every person not settled in this launch: AI
 * uploads stay back, adding by hand does not depend on it.
 */
export interface UnsureWithdrawals {
  has(userId: string): boolean;
  set(userId: string, unsure: boolean): void;
  /**
   * How many withdrawals were tapped for this person in this launch: goes up synchronously at the tap. A photo the
   * gate let through is sent only while this is unchanged (scan/flow.ts), so a withdrawal during the file reads, a
   * token renewal or before a retry after a 401 stops it.
   */
  withdrawals(userId: string): number;
  subscribe(listener: () => void): () => void;
  /** Resolves once what the Keychain kept is loaded (at once without `storage`). Never rejects. */
  ready(): Promise<void>;
  /** Forgets every one, also in the Keychain (a cleaner). */
  clear(): Promise<void>;
}

/** The Keychain key of the unsure withdrawals, per environment, like the session's (auth/token-store.ts). */
export const unsureKey = (environment: string): string => `cellr.ai-unsure.${environment}`;

export function createUnsureWithdrawals(persist?: {
  storage: SecureStorage;
  key: string;
}): UnsureWithdrawals {
  const unsure = new Set<string>();
  const listeners = new Set<() => void>();
  /** Changed in this launch before the load came back: this launch's answer wins. */
  const touched = new Set<string>();
  const tapped = new Map<string, number>();
  /** The Keychain item could not be read, or the last write failed: unsure for everyone not settled since. */
  let unreadable = false;
  let unsaved = false;
  const tell = () => {
    for (const listener of listeners) listener();
  };
  /**
   * Writes in order, each the whole list. A failure keeps the memory's answer, marks the store unsaved (unsure for
   * everyone not settled in this launch) and is written again before the gate decides next.
   */
  let writing: Promise<void> = Promise.resolve();
  const write = () => {
    if (!persist) return writing;
    writing = writing.then(async () => {
      const ids = [...unsure].sort();
      try {
        if (ids.length) await persist.storage.setItem(persist.key, JSON.stringify(ids));
        else await persist.storage.deleteItem(persist.key);
        unsaved = false;
      } catch {
        unsaved = true;
      }
    });
    return writing;
  };
  const loaded: Promise<void> = persist
    ? persist.storage
        .getItem(persist.key)
        .then((text) => {
          const ids: unknown = text ? JSON.parse(text) : [];
          if (!Array.isArray(ids)) {
            unreadable = true;
            return;
          }
          let more = false;
          for (const id of ids)
            if (typeof id === "string" && !touched.has(id) && !unsure.has(id)) {
              unsure.add(id);
              more = true;
            }
          if (more) tell();
        })
        .catch(() => {
          unreadable = true; // what it held is unknown: nobody's withdrawal is taken as settled
          tell();
        })
    : Promise.resolve();
  return {
    has: (userId) => unsure.has(userId) || ((unreadable || unsaved) && !touched.has(userId)),
    withdrawals: (userId) => tapped.get(userId) ?? 0,
    set(userId, value) {
      if (value) tapped.set(userId, (tapped.get(userId) ?? 0) + 1);
      touched.add(userId);
      if (unsure.has(userId) === value) return;
      if (value) unsure.add(userId);
      else unsure.delete(userId);
      void write();
      tell();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    // a write that failed is tried again before the gate decides
    ready: () => loaded.then(() => (unsaved ? write() : undefined)),
    async clear() {
      await loaded;
      unsure.clear();
      unreadable = false;
      if (persist) {
        await writing;
        await persist.storage.deleteItem(persist.key);
      }
      // The item is gone, so a write that failed before is settled too: the next person starts clean. `tapped` only
      // counts up, so a photo let through before cannot match again.
      unsaved = false;
      touched.clear();
      tell();
    },
  };
}

/**
 * An answer that says consent is not current settles a withdrawal that got no answer: the server agrees that no photo
 * goes. One that still says current settles nothing (the withdrawal may not have arrived yet, or arrived after the
 * answer was made): the app goes on assuming it was withdrawn until the person decides again.
 */
export function settleUnsure(
  unsure: UnsureWithdrawals,
  userId: string,
  consent: WineConsent,
): void {
  if (consent.kind === "known" && !consent.view.current) unsure.set(userId, false);
}
