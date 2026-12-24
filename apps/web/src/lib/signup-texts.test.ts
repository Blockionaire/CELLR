import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import nl from "../../messages/nl.json";
import { signupTextsIn } from "./signup-texts";

describe("signupTextsIn (CELLR_SIGNUP_TEXTS)", () => {
  it.each([undefined, "", " ", "on", "true", "1", "OPEN", "invite", "opened"])(
    "%j keeps the invite-only texts",
    (value) => expect(signupTextsIn({ CELLR_SIGNUP_TEXTS: value })).toBe("invite"),
  );
  it("only open says that sign-up is open", () =>
    expect(signupTextsIn({ CELLR_SIGNUP_TEXTS: " open " })).toBe("open"));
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
