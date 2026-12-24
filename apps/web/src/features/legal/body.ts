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

/** The three documents, and the order of their sections (each a `title` and a `body` in messages, `legal.<doc>`). */
export const LEGAL_DOCS = {
  privacy: [
    "who",
    "data",
    "why",
    "ai",
    "recipients",
    "sees",
    "device",
    "iphone",
    "retention",
    "deletion",
    "rights",
    "changes",
  ],
  terms: ["what", "account", "content", "ai", "drinking", "service", "ending", "changes"],
  support: ["contact", "signIn", "delete", "export", "iphone", "privacy"],
} as const;
export type LegalDoc = keyof typeof LEGAL_DOCS;

export const LEGAL_PATHS = {
  privacy: "/privacy",
  terms: "/terms",
  support: "/support",
} as const satisfies Record<LegalDoc, string>;

/** The date the texts were last changed: bump it with every change to a `legal.*` text. */
export const LEGAL_TEXT_DATE = "2026-12-24";
