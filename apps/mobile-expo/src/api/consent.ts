import { knownMessage, type AiConsentView, type Me } from "@cellr/domain";
import { SignedOutError } from "../auth/tokens";
import { ApiError, type ApiClient } from "./client";

/**
 * THE PERSON'S AI CONSENT (WP3), as the server keeps it (packages/domain ai-consent.ts). Every consent change the
 * app sends is built here (`consentChangeBody`), and every refusal of one is read here (`consentRefusal`), so that a
 * change of the contract is a change of this file. Only the purpose `wine` is used: the Sommelier is not in v1.
 *
 * - `GET /me` answers `aiConsent: { wine, sommelier }`. Only the person sees it.
 * - `PATCH /me` with `aiConsent` alone (422 when another field comes with it):
 *   - `{ purpose, given: true, version, revision }` agrees to the text of `version`, as shown at `revision` (0 when
 *     there was no record). 409 when that text is no longer the one asked for, when the record moved on since (a
 *     withdrawal, another device), or when the server cannot keep it yet.
 *   - `{ purpose, given: false }` withdraws, always (also twice, also when nothing was given).
 *   Both answer the whole `Me` again.
 *
 * The text and its version come from the shared catalogue (the web's messages `aiConsent.wine`, copied by
 * `pnpm mobile:messages`): the screen shows that text and sends that version, never another one.
 */

/**
 * What the app knows of the person's consent to send label photos to the AI:
 * - `unknown`: the server sends no `aiConsent` at all, so it does not know consent yet (a server from before #294).
 *   The app then behaves as before WP3: photos are sent, with the notice of where they go.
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

/** Reads one purpose's view, or null when it is not one (also when `current` and `status` disagree). */
export function readConsentView(value: unknown, purpose: "wine"): AiConsentView | null {
  if (!isRecord(value)) return null;
  const { current, status, version, givenAt, withdrawnAt, requiredVersion, revision } = value;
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
  };
}

/** The wine consent in a `GET /me` (or `PATCH /me`) answer. */
export function wineConsentOf(me: Me): WineConsent {
  const all: unknown = me.aiConsent;
  if (all === undefined) return { kind: "unknown" };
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

/** One consent change, as the person made it on screen. */
export type ConsentChange =
  /** Agree to the text of `version` (the one shown), seen at `revision`. */
  { given: true; version: string; revision: number } | { given: false };

/** The body of `PATCH /me` for a change: `aiConsent` alone, purpose `wine`. */
export function consentChangeBody(change: ConsentChange): {
  aiConsent: Record<string, unknown>;
} {
  return change.given
    ? {
        aiConsent: {
          purpose: "wine",
          given: true,
          version: change.version,
          revision: change.revision,
        },
      }
    : { aiConsent: { purpose: "wine", given: false } };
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
  const me = await api.patch<Me>("/me", consentChangeBody(change), {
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
 * "moved" (the record changed since the person looked), "notYet" (the server cannot keep it yet), "required" (403
 * CONSENT_REQUIRED). After any of them the consent is read again (never trusted from the cache), and the person
 * decides again; nothing is resent by itself.
 */
export type ConsentRefusal = "changed" | "moved" | "notYet" | "required";

export function consentRefusal(error: unknown): ConsentRefusal | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "CONSENT_REQUIRED") return "required";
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
 * person in memory only (after a restart `GET /me` is read again), so another person on the phone never inherits it.
 */
export interface UnsureWithdrawals {
  has(userId: string): boolean;
  set(userId: string, unsure: boolean): void;
  subscribe(listener: () => void): () => void;
}

export function createUnsureWithdrawals(): UnsureWithdrawals {
  const unsure = new Set<string>();
  const listeners = new Set<() => void>();
  return {
    has: (userId) => unsure.has(userId),
    set(userId, value) {
      if (unsure.has(userId) === value) return;
      if (value) unsure.add(userId);
      else unsure.delete(userId);
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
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
