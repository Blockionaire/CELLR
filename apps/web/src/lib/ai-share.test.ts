import { AI_SHARE_USED, knownMessage, shareWord } from "@cellr/domain";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import nl from "../../messages/nl.json";

/** Every place on the web that says the AI is used up, each with the values its screen gives. */
const PLACES = [
  "scan.unread.budget",
  "scan.series.paused",
  "purchaseCheck.reason.budget",
  "sommelier.reason.limit",
] as const;

describe("a person's own share of the AI, used up", () => {
  it.each([
    ["en", en, /works again tomorrow morning/, /1st of next month/, /used up your AI/],
    ["nl", nl, /Morgenochtend werkt het weer/, /1e van de volgende maand/, /Je AI voor .* is op/],
  ] as const)("%s: every screen says when it works again", (locale, messages, day, month, all) => {
    // a message that cannot be read, or that misses a value, throws here instead of showing its key
    const t = createTranslator({
      locale,
      messages: messages as typeof en,
      onError: (e) => {
        throw e;
      },
    });
    for (const place of PLACES) {
      const says = (share: "day" | "month" | null) =>
        t(place, { count: 2, share: shareWord(share) });
      expect(says("day"), place).toMatch(day);
      expect(says("month"), place).toMatch(month);
      // Only a label may use the whole share. The rest stops a little earlier, when the scanner may still work, so it
      // must not say that all of it is gone.
      const label = !place.startsWith("sommelier.");
      for (const share of ["day", "month"] as const)
        expect(all.test(says(share)), place).toBe(label);
      // everybody's limit, or an answer from before this field
      expect(says(null), place).not.toMatch(/\{|select/);
      expect(says(null), place).not.toMatch(day);
    }
    for (const [share, words] of [
      ["day", day],
      ["month", month],
    ] as const) {
      const known = knownMessage(AI_SHARE_USED[share]);
      expect(known).not.toBeNull();
      for (const text of [
        t(`errors.known.${known!}`),
        t(share === "day" ? "bulkProfiles.halt.shareDay" : "bulkProfiles.halt.shareMonth"),
      ]) {
        expect(text).toMatch(words);
        expect(text).not.toMatch(all);
      }
    }
  });
});
