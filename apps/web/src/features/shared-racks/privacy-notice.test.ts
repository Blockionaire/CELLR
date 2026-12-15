import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { PRIVACY_NOTICE_SECTIONS } from "./privacy-notice";

describe("the privacy notice", () => {
  it("has exactly the listed sections and paragraphs, in both languages", () => {
    const expected: Record<string, string[]> = {};
    for (const { title, paragraphs } of PRIVACY_NOTICE_SECTIONS)
      for (const key of [title, ...paragraphs]) {
        const [section, item] = key.split(".") as [string, string];
        (expected[section] ??= []).push(item);
      }
    for (const items of Object.values(expected)) items.sort();
    for (const messages of [en, nl]) {
      const { title, intro, ...sections } = messages.sharedRacks.privacy.page;
      expect(title).toBeTruthy();
      expect(intro).toBeTruthy();
      expect(
        Object.fromEntries(
          Object.entries(sections).map(([k, v]) => [k, Object.keys(v as object).sort()]),
        ),
      ).toEqual(expected);
      for (const v of Object.values(sections))
        for (const text of Object.values(v as Record<string, string>)) expect(text).toBeTruthy();
    }
  });

  it("is information, not consent: the short layer says so in both languages", () => {
    for (const messages of [en, nl]) {
      const p = messages.sharedRacks.privacy;
      for (const k of ["briefTitle", "brief", "briefNote", "readAll", "nameHint"] as const)
        expect(p[k]).toBeTruthy();
    }
  });
});
