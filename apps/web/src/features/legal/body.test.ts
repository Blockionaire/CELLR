import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { LEGAL_DOCS, parseLegalBody, SOURCE_LINKS } from "./body";

describe("parseLegalBody", () => {
  it("splits paragraphs on a blank line and joins wrapped lines", () => {
    expect(parseLegalBody("One\nline.\n\nTwo.")).toEqual([
      { kind: "p", text: "One line." },
      { kind: "p", text: "Two." },
    ]);
  });
  it("reads a list, also after an opening sentence", () => {
    expect(parseLegalBody("We keep:\n- a\n- b\n\n- c")).toEqual([
      { kind: "p", text: "We keep:" },
      { kind: "ul", items: ["a", "b"] },
      { kind: "ul", items: ["c"] },
    ]);
  });
});

describe("the legal texts", () => {
  type Texts = Record<string, Record<string, unknown>>;
  for (const [lang, messages] of [
    ["en", en],
    ["nl", nl],
  ] as const) {
    const legal = (messages as unknown as { legal: Texts }).legal;
    it(`${lang}: every document has a title, an intro and each section's title and body`, () => {
      for (const [doc, sections] of Object.entries(LEGAL_DOCS)) {
        const texts = legal[doc] as Record<string, unknown>;
        expect(typeof texts.title, `${doc}.title`).toBe("string");
        expect(typeof texts.intro, `${doc}.intro`).toBe("string");
        for (const s of sections) {
          const section = texts[s] as { title?: unknown; body?: unknown } | undefined;
          expect(typeof section?.title, `${doc}.${s}.title`).toBe("string");
          expect(typeof section?.body, `${doc}.${s}.body`).toBe("string");
        }
      }
    });
    it(`${lang}: the texts hold no placeholders, addresses or links of their own`, () => {
      // who runs CELLR comes from the environment, never from the repository
      const strings = (v: unknown): string[] =>
        typeof v === "string"
          ? [v]
          : v && typeof v === "object"
            ? Object.values(v).flatMap(strings)
            : [];
      const all = Object.keys(LEGAL_DOCS)
        .flatMap((doc) => strings(legal[doc]))
        .join("\n");
      expect(all).not.toMatch(/[{}]/);
      expect(all).not.toMatch(/@|https?:\/\//);
    });
    it(`${lang}: the data sources are credited as their licences and rights records ask`, () => {
      const { grapes, wines } = messages.legal.sources;
      // CC BY 3.0 section 4(b): the author, the title, the copyright notice, the work and the licence (both linked)
      for (const part of [
        "Kym Anderson",
        "Which Winegrape Varieties are Grown Where?",
        "© 2013 Kym Anderson",
        "CC BY 3.0",
      ])
        expect(grapes.body).toContain(part);
      expect(SOURCE_LINKS.grapes).toEqual({
        paper: "https://doi.org/10.20851/winegrapes",
        licence: "https://creativecommons.org/licenses/by/3.0/",
      });
      // the citation the authors of X-Wines ask for, word for word as on "Ratings and sources"
      expect(wines.body).toContain(messages.aboutRatings.citation);
      for (const [section, links] of Object.entries(SOURCE_LINKS))
        for (const [link, href] of Object.entries(links)) {
          const texts = messages.legal.sources[section as keyof typeof SOURCE_LINKS];
          expect(texts, section).toHaveProperty(link);
          expect(href).toMatch(/^https:\/\//);
        }
    });
    it(`${lang}: the shared wine list is turned off where Profile has it`, () => {
      const { title, turnOff } = messages.profile.catalog;
      const { body } = messages.legal.privacy.wineList;
      expect(body).toContain(`“${title}”`);
      expect(body).toContain(`“${turnOff}”`);
    });
  }
});
