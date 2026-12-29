import { shareWord, type AddBottlesResult } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { SignedOutError } from "../../auth/tokens";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import { PermissionDeniedError } from "../../scan/flow";
import {
  addErrorText,
  cameraDenied,
  leaveLabel,
  replayText,
  savedLines,
  savedWine,
  startNotice,
  unreadText,
  type Translate,
} from "./copy";

/** The real catalogue, failing on any missing or broken message, as the phone would show it. */
function translator(locale: Locale): Translate {
  const t = createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  });
  return t as unknown as Translate;
}
const en = translator("en");
const nl = translator("nl");

const saved = (overrides: Partial<AddBottlesResult> = {}): AddBottlesResult => ({
  wine: {
    id: "w1",
    producer: "Domaine Fictif",
    name: "Cuvée Exemple",
    type: "red",
    countryCode: "FR",
    region: null,
  },
  vintageId: "v1",
  year: 2019,
  bottleIds: ["b1"],
  placed: 0,
  unplaced: 1,
  placeLabel: null,
  ...overrides,
});

describe("a limit, in words that say when to try again", () => {
  // 14:00:00 local time, so the clock time is the same wherever the test runs.
  const now = new Date(2026, 11, 22, 14, 0, 0).getTime();

  it("names the time on the person's clock when the server says how long (retryAfterSeconds)", () => {
    const limited = new ApiError("RATE_LIMITED", "Too many requests.", true, 120);
    expect(addErrorText(en, limited, { now, locale: "en-GB" })).toBe(
      "That is a lot in a short time. You can try again at 14:02. Nothing you did is lost.",
    );
    expect(addErrorText(nl, limited, { now, locale: "nl-NL" })).toContain("14:02");
  });

  it("says 'in a little while' when the server does not say", () => {
    const limited = new ApiError("RATE_LIMITED", "Too many requests.", true);
    expect(addErrorText(en, limited, { now })).toBe(
      "That is a lot in a short time. Try again in a little while. Nothing you did is lost.",
    );
    expect(addErrorText(nl, limited, { now })).not.toBe(addErrorText(en, limited, { now }));
  });

  it("offline only when the phone has no connection; otherwise the web's network sentence", () => {
    const network = new ApiError("NETWORK", "", true);
    expect(addErrorText(en, network, { offline: true })).toBe(
      "You're offline. What you entered is kept: try again when you are back online.",
    );
    expect(addErrorText(en, network, { offline: false })).toBe(en("errors.network"));
  });

  it("a spot taken meanwhile is the server's own sentence, translated", () => {
    const taken = new ApiError("CONFLICT", "That spot was just taken. Pick another.", false);
    expect(addErrorText(en, taken)).toBe(en("errors.known.spotTaken"));
    expect(addErrorText(nl, taken)).toBe(nl("errors.known.spotTaken"));
  });

  it("nothing when the session ended: the screen goes away", () => {
    expect(addErrorText(en, new SignedOutError())).toBeNull();
  });
});

describe("what the scanner says before and after", () => {
  it("a refused camera leads to Settings; any other failure says to try again", () => {
    const denied = { status: "failed" as const, error: new PermissionDeniedError("camera") };
    expect(cameraDenied(denied)).toBe(true);
    expect(startNotice(en, denied)).toBe(
      "CELLR may not use the camera. Allow it in Settings, or choose a photo instead.",
    );
    const broken = { status: "failed" as const, error: new Error("manipulator") };
    expect(cameraDenied(broken)).toBe(false);
    expect(startNotice(nl, broken)).toBe(nl("mobile.add.camera.failed"));
    expect(startNotice(en, { status: "pending" })).toBe(en("mobile.add.scan.pending"));
    expect(startNotice(en, { status: "started" })).toBeNull();
    expect(startNotice(en, { status: "cancelled" })).toBeNull();
  });

  it("an unreadable label says why, as the web does, also without a reason", () => {
    expect(unreadText(en, { reason: "not-a-label" })).toBe(en("scan.unread.not-a-label"));
    expect(unreadText(nl, { reason: null })).toBe(nl("scan.unread.ai-down"));
  });

  it("the AI used up: when it works again, for this person's day or month, in both languages", () => {
    const budget = (share?: "day" | "month") => ({
      reason: "budget" as const,
      ...(share ? { share } : {}),
    });
    expect(unreadText(en, budget("day"))).toMatch(/your AI for today\. .*tomorrow morning\.$/);
    expect(unreadText(en, budget("month"))).toMatch(/for this month\. .*1st of next month\.$/);
    expect(unreadText(nl, budget("day"))).toMatch(/voor vandaag is op\. Morgenochtend/);
    expect(unreadText(nl, budget("month"))).toMatch(/1e van de volgende maand/);
    // everybody's, or a server that does not say whose
    expect(unreadText(en, budget())).toContain("If you've used the AI a lot today");
    const stop = (share: "day" | "month" | null) =>
      nl("mobile.batch.stop.budget", { share: shareWord(share) });
    expect(stop("day")).toContain("Morgenochtend werkt het weer.");
    expect(stop("month")).toContain("1e van de volgende maand");
    expect(stop(null)).toContain("dan kan het morgen weer");
  });

  it("the way out is named for what it does", () => {
    expect(leaveLabel(en, null)).toBe(en("common.cancel"));
    expect(leaveLabel(en, { busy: "saving", saved: null, attempts: 1 })).toBe(
      "Leave (saving continues)",
    );
    expect(leaveLabel(nl, { busy: null, saved: null, attempts: 1 })).toBe(
      nl("mobile.add.leave.kept"),
    );
    expect(leaveLabel(en, { busy: null, saved: saved(), attempts: 1 })).toBe("Done");
    expect(leaveLabel(en, { busy: null, saved: null, attempts: 0, wished: true })).toBe("Done");
    expect(leaveLabel(en, { busy: null, saved: null, attempts: 0 }, true)).toBe(
      en("mobile.add.leave.kept"),
    );
  });

  it("a repeated save says that nothing was added twice", () => {
    expect(replayText(en, saved())).toBeNull();
    expect(replayText(en, saved({ replayed: true }))).toBe(en("mobile.add.saved.replayed"));
  });

  it("another wine chosen after a try that had gone through: the screen names the wine it became, not the last one chosen", () => {
    const first = saved({ replayed: true, replayedDifferent: true });
    for (const t of [en, nl]) {
      expect(replayText(t, first)).toContain("Domaine Fictif · Cuvée Exemple · 2019");
      expect(savedLines(t, first).bottles).toContain("Domaine Fictif Cuvée Exemple 2019"); // and VoiceOver says it
    }
    expect(replayText(en, first)).toContain("not added");
  });
});

describe("the done state, as the web words it", () => {
  it("names the wine, the number of bottles and where they went", () => {
    expect(savedWine(saved())).toBe("Domaine Fictif · Cuvée Exemple · 2019");
    expect(savedLines(en, saved())).toEqual({
      bottles: "1 bottle of Domaine Fictif Cuvée Exemple 2019",
      where: "Not placed yet. You can give it a spot later.",
    });
    expect(
      savedLines(
        en,
        saved({ bottleIds: ["b1", "b2", "b3"], placed: 3, unplaced: 0, placeLabel: "Rack" }),
      ).where,
    ).toBe("In Rack.");
    expect(
      savedLines(
        en,
        saved({ bottleIds: ["b1", "b2", "b3"], placed: 2, unplaced: 1, placeLabel: "Rack" }),
      ).where,
    ).toBe("2 in Rack, 1 without a place yet.");
  });

  it("names the first bottle's spot when one was asked for", () => {
    const one = savedLines(
      en,
      saved({ placed: 1, unplaced: 0, placeLabel: "Rack", firstSlot: { row: 2, col: 3 } }),
    );
    expect(one.where).toBe(`In Rack · ${en("vintage.spot", { row: 2, col: 3 })}.`);
    const two = savedLines(
      nl,
      saved({
        bottleIds: ["b1", "b2"],
        placed: 2,
        unplaced: 0,
        placeLabel: "Rek",
        firstSlot: { row: 1, col: 1 },
      }),
    );
    expect(two.where).toContain(nl("vintage.spot", { row: 1, col: 1 }));
    expect(two.bottles).not.toBe(savedLines(en, saved({ bottleIds: ["b1", "b2"] })).bottles);
  });
});
