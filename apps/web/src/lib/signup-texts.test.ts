import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import nl from "../../messages/nl.json";
import {
  DOCS_THAT_CHANGE,
  LEGAL_PATHS,
  LEGAL_TEXT_DATE,
  legalTextDate,
  type LegalDoc,
} from "@/features/legal/body";
import { signupTextsIn } from "./signup-texts";

describe("signupTextsIn (CELLR_SIGNUP_TEXTS)", () => {
  it.each([
    ...[undefined, "", " ", "on", "true", "1", "invite", "2027-01-31", "OPEN 2027-01-31"],
    ...[
      "open",
      "open today",
      "open 31-01-2027",
      "open 2027-02-31",
      "open 2027-13-01",
      "opened 2027-01-31",
    ],
  ])("%j keeps the invite-only texts", (value) =>
    expect(signupTextsIn({ CELLR_SIGNUP_TEXTS: value })).toEqual({ say: "invite" }),
  );
  it("only open with its day says that sign-up is open, and since when", () =>
    expect(signupTextsIn({ CELLR_SIGNUP_TEXTS: " open 2027-01-31 " })).toEqual({
      say: "open",
      since: "2027-01-31",
    }));
});

const INVITE = /invite-only|still being built|alleen op uitnodiging|nog in ontwikkeling/i;

/** Every text that says CELLR is invite-only, by its key. */
function saying(messages: unknown, at = ""): string[] {
  if (typeof messages === "string") return INVITE.test(messages) ? [at] : [];
  if (!messages || typeof messages !== "object") return [];
  return Object.entries(messages).flatMap(([key, value]) =>
    saying(value, at ? `${at}.${key}` : key),
  );
}

describe("the texts are true before and after opening", () => {
  // Each of these has an "open" version beside it, except the refusal itself: only an address the database refused
  // meets that one, so it is true whenever it is shown. A new sentence about being invite-only needs one too.
  it.each([
    ["en", en],
    ["nl", nl],
  ] as const)("%s: every sentence about being invite-only follows the setting", (_, messages) => {
    expect(saying(messages).sort()).toEqual([
      "errors.SIGNUP_CLOSED",
      "legal.support.signIn.body",
      "legal.terms.what.body",
      "welcome.status.invite",
    ]);
    expect(messages.legal.support.signIn.bodyOpen).toBeTruthy();
    expect(messages.legal.terms.what.bodyOpen).toBeTruthy();
    expect(messages.welcome.status.open).toBeTruthy();
  });
});

describe("legalTextDate: when a legal page was last updated", () => {
  const open = { say: "open", since: "2999-01-31" } as const;
  it("moves with the texts that change when sign-up opens, and only with those", () => {
    expect(legalTextDate("terms", open)).toBe("2999-01-31");
    expect(legalTextDate("support", open)).toBe("2999-01-31");
    expect(legalTextDate("privacy", open)).toBe(LEGAL_TEXT_DATE);
    for (const doc of ["terms", "support", "privacy"] as const)
      expect(legalTextDate(doc, { say: "invite" })).toBe(LEGAL_TEXT_DATE);
  });
  it("a later change of the texts counts again", () =>
    expect(legalTextDate("terms", { say: "open", since: "2000-01-01" })).toBe(LEGAL_TEXT_DATE));
  it("names exactly the pages that have a text for open sign-up", () => {
    for (const messages of [en, nl])
      for (const doc of Object.keys(LEGAL_PATHS) as LegalDoc[])
        expect(JSON.stringify(messages.legal[doc]).includes('"bodyOpen"'), doc).toBe(
          DOCS_THAT_CHANGE.includes(doc),
        );
  });
});

/** Every file under `dir` (from src/) that names the setting or its reader. */
function naming(dir: string): string[] {
  const root = path.resolve(import.meta.dirname, "..");
  return readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .filter((file) =>
      /signup-?texts/i.test(readFileSync(path.join(root, dir, file), "utf8").replaceAll("_", "")),
    )
    .map((file) => `${dir}/${file.replaceAll("\\", "/")}`);
}

it("the setting changes texts, never access: no route, service or database code reads it", () => {
  expect(naming("app/api")).toEqual([]);
  // env.ts reads the variable for the pages; the register names it
  expect(naming("server").sort()).toEqual(["server/env.ts", "server/system/registry.ts"]);
});
