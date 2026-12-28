import {
  PriceRounds,
  readKeptPrices,
  type PriceAnswer,
  type PriceGapsView,
  type PriceRoundDeps,
} from "@cellr/domain";
import { ApiError, type ApiClient } from "../../api/client";
import { askPrice, fetchPriceGaps } from "../../api/insight";
import { sessionGone } from "../../api/write-runner";
import { SignedOutError } from "../../auth/tokens";
import type { AiConsentGate } from "../../scan/consent-gate";
import type { ScanScope } from "../../scan/scope";

/**
 * THE ROUND THAT LOOKS UP MISSING PRICES, IN THE APP: the domain's `PriceRounds` (packages/domain/src/price-rounds.ts,
 * where its rules are) with the app's own API client, consent gate and file.
 *
 * - One per person and household for as long as the app is open, outside the screens (runtime.ts), so leaving Insights
 *   does not stop it. iOS stops the app soon after it goes to the background: the wine on its way may then get no
 *   answer, and the round goes on when the app is in front again (`wake`).
 * - The consent gate is asked right before every wine, and a withdrawal tapped after it said yes still stops the send
 *   (as features/cellar/insight-ask.ts does for one wine).
 * - Every request names the household the round is for. In another household, or signed out, nothing is sent.
 * - Kept in one file, per person and household: vintage ids, counts and moments, never a name or a price. Every wipe
 *   deletes it (wipe.ts). When it cannot be read or written, the round works for this launch.
 */
export interface TextFile {
  read(): string | null;
  write(text: string): void;
  remove(): void;
}

export interface PriceRoundsLinks {
  api: ApiClient;
  gate: AiConsentGate;
  /** Who is signed in, and the household on screen. */
  scope: () => ScanScope;
  /** Prices were found: the answers that show them are out of date. */
  found: (userId: string) => void;
}

export interface PriceRoundsStore {
  /** Once, at launch: the wipe's list (which has `clear`) is made before the API client. */
  connect(links: PriceRoundsLinks): void;
  /** The round of this person in this household; the same one for every screen. */
  of(owner: PriceOwner): PriceRounds;
  /** The app is in front again: what stopped for want of a connection goes on. */
  wake(): void;
  /** Ends every round and deletes the file (a cleaner): throws when it could not be deleted. */
  clear(): void;
}

export interface PriceOwner {
  userId: string;
  householdId: string;
}

/** A withdrawal was tapped after the gate said yes: nothing was sent. */
class WithdrawnMeanwhileError extends Error {}

/** The session, the person or the household is another one now. */
const gone = (error: unknown): boolean =>
  sessionGone(error) ||
  (error instanceof ApiError &&
    (error.code === "HOUSEHOLD_CHANGED" || error.code === "PERSON_CHANGED"));

const NO_CONSENT: PriceAnswer = { result: "stop", why: "consent", until: null };

/** The two calls, for one person in one household. */
export function priceCalls(
  { userId, householdId }: PriceOwner,
  { api, gate, scope }: Omit<PriceRoundsLinks, "found">,
): Pick<PriceRoundDeps, "gaps" | "ask"> {
  const here = () => {
    const now = scope();
    return now.userId === userId && now.householdId === householdId;
  };
  return {
    async gaps(): Promise<PriceGapsView> {
      if (!here()) throw new SignedOutError();
      const view = await fetchPriceGaps(api, { generation: api.generation() });
      if (view.householdId !== householdId) throw new Error("another household is active");
      return view;
    },
    async ask(vintageId): Promise<PriceAnswer> {
      const generation = api.generation();
      if (!here()) return { result: "left" };
      const since = gate.withdrawals?.(userId);
      let consent;
      try {
        consent = await gate.beforeSendingPhoto(userId);
      } catch (error) {
        return { result: gone(error) || !here() ? "left" : "unsent" };
      }
      if (api.generation() !== generation || !here()) return { result: "left" };
      if (consent === "needed") return NO_CONSENT;
      let sent = false;
      try {
        return await askPrice(api, vintageId, {
          generation,
          household: householdId,
          // a round can go on for an hour: nobody waits for one wine of it, and filling the saved copy does not either
          quiet: true,
          beforeSend: () => {
            if (!here()) throw new SignedOutError();
            if (gate.withdrawals?.(userId) !== since) throw new WithdrawnMeanwhileError();
            sent = true;
          },
        });
      } catch (error) {
        if (error instanceof WithdrawnMeanwhileError) return NO_CONSENT;
        if (gone(error)) return { result: "left" };
        const code = error instanceof ApiError ? error.code : null;
        if (code === "CONSENT_REQUIRED") return NO_CONSENT;
        if (code === "NETWORK") return { result: sent ? "lost" : "unsent" };
        return { result: "failed" };
      }
    },
  };
}

export function createPriceRounds(file: TextFile): PriceRoundsStore {
  let links: PriceRoundsLinks | null = null;
  const rounds = new Map<string, PriceRounds>();
  /** What the file holds, one text per owner; null: not read yet in this launch. */
  let kept: Record<string, string> | null = null;
  const all = (): Record<string, string> => {
    if (kept) return kept;
    try {
      const read: unknown = JSON.parse(file.read() ?? "{}");
      kept = Object.fromEntries(
        Object.entries(typeof read === "object" && read !== null ? read : {}).filter(
          (e): e is [string, string] => typeof e[1] === "string",
        ),
      );
    } catch {
      kept = {};
    }
    return kept;
  };
  return {
    connect(to) {
      links = to;
    },
    of(owner) {
      const key = `${owner.userId}:${owner.householdId}`;
      const have = rounds.get(key);
      if (have) return have;
      if (!links) throw new Error("The price look-ups are not connected yet.");
      const { found } = links;
      const made = new PriceRounds({
        ...priceCalls(owner, links),
        load: () => readKeptPrices(all()[key]),
        save: (state) => {
          all()[key] = JSON.stringify(state);
          file.write(JSON.stringify(all()));
        },
        onFound: () => found(owner.userId),
      });
      rounds.set(key, made);
      return made;
    },
    wake() {
      for (const round of rounds.values()) void round.wake();
    },
    clear() {
      for (const round of rounds.values()) round.end();
      rounds.clear();
      kept = null;
      file.remove();
    },
  };
}
