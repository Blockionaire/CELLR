import type { SignupTexts } from "@/lib/signup-texts";

/** The legal texts are plain strings in messages/*.json: paragraphs split by a blank line, list items by "- ". */
export type LegalBlock = { kind: "p"; text: string } | { kind: "ul"; items: string[] };

export function parseLegalBody(text: string): LegalBlock[] {
  return text
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .flatMap((chunk): LegalBlock[] => {
      const lines = chunk.split("\n").map((l) => l.trim());
      // a chunk may open with a sentence and go on as a list ("We store:\n- a\n- b")
      const first = lines.findIndex((l) => l.startsWith("- "));
      const lead = first === -1 ? lines : lines.slice(0, first);
      const items = first === -1 ? [] : lines.slice(first);
      const out: LegalBlock[] = [];
      if (lead.length > 0) out.push({ kind: "p", text: lead.join(" ") });
      if (items.length > 0)
        out.push({ kind: "ul", items: items.map((l) => l.replace(/^- /, "").trim()) });
      return out;
    });
}

/** The documents, and the order of their sections (each a `title` and a `body` in messages, `legal.<doc>`). */
export const LEGAL_DOCS = {
  privacy: [
    "who",
    "data",
    "why",
    "ai",
    "recipients",
    "sees",
    "wineList",
    "device",
    "iphone",
    "retention",
    "deletion",
    "rights",
    "changes",
  ],
  terms: ["what", "account", "content", "ai", "drinking", "service", "ending", "changes"],
  support: ["contact", "signIn", "delete", "export", "iphone", "privacy"],
  sources: ["grapes", "wines"],
} as const;
export type LegalDoc = keyof typeof LEGAL_DOCS;

export const LEGAL_PATHS = {
  privacy: "/privacy",
  terms: "/terms",
  support: "/support",
  sources: "/sources",
} as const satisfies Record<LegalDoc, string>;

/**
 * The links under a section of the "Data sources" page: the licence each source is used under, and the work it asks to
 * be cited (SOURCE_RIGHTS_REGISTER.md §1b and §3a). The words are `legal.sources.<section>.<link>` in the messages.
 */
export const SOURCE_LINKS = {
  grapes: {
    paper: "https://doi.org/10.20851/winegrapes",
    licence: "https://creativecommons.org/licenses/by/3.0/",
  },
  wines: {
    paper: "https://doi.org/10.3390/bdcc7010020",
    licence: "https://creativecommons.org/publicdomain/zero/1.0/",
  },
} as const satisfies Record<(typeof LEGAL_DOCS)["sources"][number], Record<string, string>>;

/** The date the texts were last changed: bump it with every change to a `legal.*` text. */
export const LEGAL_TEXT_DATE = "2026-12-29";

/** The pages with a text that changes on the day sign-up opens (`bodyOpen`, docs/OPEN-SIGNUP.md). */
export const DOCS_THAT_CHANGE: readonly LegalDoc[] = ["terms", "support"];

/** When what a page now says was last changed: that day too, for a page whose text changed with it. */
export const legalTextDate = (doc: LegalDoc, signup: SignupTexts): string =>
  signup.say === "open" && DOCS_THAT_CHANGE.includes(doc) && signup.since > LEGAL_TEXT_DATE
    ? signup.since
    : LEGAL_TEXT_DATE;
