import {
  formatVintage,
  shareWord,
  yearsSaid,
  type AddBottlesResult,
  type HaveIt,
  type ScanResult,
} from "@cellr/domain";
import { ApiError } from "../../api/client";
import type { StartResult } from "../../scan/flow";
import { PermissionDeniedError } from "../../scan/flow";
import { isByHand } from "../../scan/by-hand";
import type { ScanDraft } from "../../scan/store";
import { errorText, type Translate } from "../places/copy";

/**
 * THE WORDS OF ADDING A BOTTLE (WP5) that are built from data: what a failure says, what was saved, the scanner's
 * way out. Plain TypeScript over a translator, so copy.test.ts checks them in English and Dutch against the real
 * catalogue. The words are the web's (`scan`, `addBottle`, `vintage`, `errors`, `offline`) wherever the web has
 * them, and the app's own (`mobile.add`) for what only the app says.
 */

export type { Translate };

/**
 * Which years of a suggested wine are in the cellar beside the bottle in hand, as the website says it: "You have this
 * wine, from 2016". Null when there is none of it, or the cellar is not known. `asked`: it is not known to be this wine
 * (`isAsked`), so which years of it there are, and whether it is the same.
 */
export function haveText(t: Translate, have: HaveIt | null, asked = false): string | null {
  if (have === null) return null;
  const from = t("scan.have.from", yearsSaid(have.kind === "same" ? [have.year] : have.years));
  if (asked) return t("scan.have.ask", { from });
  if (have.kind === "same") return t("scan.have.same", { from, count: have.bottles });
  return have.kind === "other"
    ? t("scan.have.other", { from, year: have.year === null ? "none" : String(have.year) })
    : t("scan.have.unknown", { from });
}

/** "14:32", in the person's own clock. */
export function clockTime(at: number, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(at);
  } catch {
    const d = new Date(at);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
}

/**
 * A failed call while adding, in the person's words. A limit (429) says when the person can try again, when the
 * server says so (`retryAfterSeconds`: a time on their clock), and else that it will be possible in a little while.
 * "Offline" when the phone has no connection and the server was not reached. Everything else as the Places say it
 * (features/places/copy.ts `errorText`: the web's sentences). Null when the session ended: the screen goes away.
 */
export function addErrorText(
  t: Translate,
  error: unknown,
  context: { offline?: boolean; locale?: string; now?: number } = {},
): string | null {
  if (error instanceof ApiError && error.code === "RATE_LIMITED") {
    const wait = error.retryAfterSeconds;
    if (wait !== null)
      return t("mobile.add.limit.until", {
        time: clockTime((context.now ?? Date.now()) + wait * 1000, context.locale ?? "en"),
      });
    return t("mobile.add.limit.later");
  }
  if (error instanceof ApiError && error.code === "NETWORK" && context.offline)
    return t("mobile.add.offline");
  return errorText(t, error);
}

/**
 * Why a photo could not be read (ScanResult.reason), as the web says it: the photo itself was kept either way. One the
 * person fills in instead was never kept, and says so.
 */
export const unreadText = (
  t: Translate,
  {
    reason,
    share,
    image,
  }: Pick<ScanResult, "reason" | "share"> & Partial<Pick<ScanResult, "image">>,
): string =>
  image && isByHand({ image })
    ? t("mobile.add.fillInBody")
    : t(`scan.unread.${reason ?? "ai-down"}`, { share: shareWord(share) });

/** What `start` did, when it says anything: the photo could not be taken, or a scan is still unfinished. */
export function startNotice(t: Translate, result: StartResult): string | null {
  if (result.status === "failed")
    return result.error instanceof PermissionDeniedError
      ? t("mobile.add.camera.denied")
      : t("mobile.add.camera.failed");
  if (result.status === "pending") return t("mobile.add.scan.pending");
  return null;
}

/** The camera was refused: the one notice that leads to the iPhone's Settings. */
export const cameraDenied = (result: StartResult): boolean =>
  result.status === "failed" && result.error instanceof PermissionDeniedError;

/** "Domaine Fictif · Cuvée Exemple · 2019": from the server's answer, which after a replay is the first add's. */
export const savedWine = (saved: AddBottlesResult): string =>
  `${saved.wine.producer} · ${saved.wine.name} · ${formatVintage(saved.year)}`;

/**
 * Whether this answer repeats an add the first try had made: said, so nobody looks for a second bottle. When something
 * else was chosen since (another wine, say), it names the wine the bottles are of: the first try's.
 */
export function replayText(t: Translate, saved: AddBottlesResult): string | null {
  if (saved.replayedDifferent)
    return t("mobile.add.saved.replayedDifferent", { wine: savedWine(saved) });
  if (saved.replayed) return t("mobile.add.saved.replayed");
  return null;
}

/** "2 bottles of …", and where they went (the web's done screen, `AddedDone`). */
export function savedLines(
  t: Translate,
  saved: AddBottlesResult,
): { bottles: string; where: string } {
  const count = saved.bottleIds.length;
  const bottles = t("addBottle.savedBottles", {
    count,
    wine: `${saved.wine.producer} ${saved.wine.name} ${formatVintage(saved.year)}`,
  });
  let where: string;
  if (saved.placeLabel !== null && saved.firstSlot && count === 1)
    where = t("addBottle.placedAll", {
      place: `${saved.placeLabel} · ${t("vintage.spot", saved.firstSlot)}`,
    });
  else if (saved.placeLabel === null) where = t("addBottle.placedNone");
  else if (saved.unplaced === 0) where = t("addBottle.placedAll", { place: saved.placeLabel });
  else
    where = t("addBottle.placedSome", {
      placed: saved.placed,
      place: saved.placeLabel,
      unplaced: saved.unplaced,
    });
  if (saved.firstSlot && count > 1)
    where = `${where} ${t("addBottle.firstAt", { spot: t("vintage.spot", saved.firstSlot) })}`;
  return { bottles, where };
}

/**
 * The scanner's way out, named for what it does (scan/flow.ts, `leave`). During a save it does not cancel anything:
 * the request goes on and the scan is kept with its key, so it never says "Cancel" then.
 */
export function leaveLabel(
  t: Translate,
  draft: Pick<ScanDraft, "busy" | "saved" | "attempts" | "wished"> | null,
  /** A wine filled in by hand stays too (scan/flow.ts, `filledIn`). */
  filled = false,
): string {
  if (draft?.saved || draft?.wished) return t("mobile.add.leave.done");
  if (draft?.busy === "saving") return t("mobile.add.leave.saving");
  if (filled || (draft && draft.attempts > 0)) return t("mobile.add.leave.kept");
  return t("common.cancel");
}

/** The currency's sign in the person's own format ("€"), or its code. */
export function currencySymbol(currency: string, locale: string): string {
  try {
    return (
      new Intl.NumberFormat(locale, { style: "currency", currency })
        .formatToParts(0)
        .find((part) => part.type === "currency")?.value ?? currency
    );
  } catch {
    return currency;
  }
}
