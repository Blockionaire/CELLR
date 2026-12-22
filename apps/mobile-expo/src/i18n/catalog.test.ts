import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator, IntlErrorCode, type IntlError } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { APP_NAME } from "../config/app-name";
import { AREAS, catalog } from "./catalog";
import { LOCALES, pickLocale } from "./locale";
import namespaces from "./web-namespaces.json";

type Tree = { [key: string]: string | Tree };

function leaves(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [`${prefix}${key}`] : leaves(value, `${prefix}${key}.`),
  );
}

const WEB = join(__dirname, "..", "..", "..", "web", "messages");

describe("the app's messages", () => {
  it("hold the same keys in English and Dutch, in every area", () => {
    for (const area of AREAS)
      expect(leaves(catalog.nl.mobile[area] as Tree).sort()).toEqual(
        leaves(catalog.en.mobile[area] as Tree).sort(),
      );
  });

  it.each(LOCALES)("are well-formed ICU messages in %s, the web's copy included", (locale) => {
    const broken: string[] = [];
    const t = createTranslator({
      locale,
      messages: catalog[locale],
      onError: (error: IntlError) => {
        // A message that needs values cannot be formatted without them; that is fine here. A syntax error is not.
        if (
          error.code === IntlErrorCode.INVALID_MESSAGE ||
          error.code === IntlErrorCode.MISSING_MESSAGE
        )
          broken.push(error.message);
      },
    });
    for (const key of leaves(catalog[locale] as unknown as Tree))
      (t as unknown as (key: string) => string)(key);
    expect(broken).toEqual([]);
  });

  it("give every area's text in both languages: no English left in the Dutch files by accident", () => {
    for (const area of AREAS) {
      const en = catalog.en.mobile[area] as Tree;
      const nl = catalog.nl.mobile[area] as Tree;
      const same = leaves(en).filter((key) => {
        const get = (tree: Tree) =>
          key
            .split(".")
            .reduce<string | Tree | undefined>(
              (node, part) => (typeof node === "object" ? node[part] : undefined),
              tree,
            );
        return get(en) === get(nl) && get(en) !== "Home";
      });
      expect(same, area).toEqual([]);
    }
  });
});

describe("the app's name", () => {
  const MOBILE = join(__dirname, "messages", "mobile");

  it("is written as {app} in the app's own files, so a rename is APP_NAME alone", () => {
    for (const file of readdirSync(MOBILE)) {
      expect(readFileSync(join(MOBILE, file), "utf8"), file).not.toContain(APP_NAME);
    }
  });

  it("is APP_NAME in every message read from them", () => {
    expect(catalog.en.mobile.onboarding.title).toBe(`Welcome to ${APP_NAME}`);
    expect(catalog.nl.mobile.onboarding.title).toBe(`Welkom bij ${APP_NAME}`);
    expect(JSON.stringify(catalog.en.mobile)).not.toContain("{app}");
    expect(JSON.stringify(catalog.nl.mobile)).not.toContain("{app}");
  });
});

describe("the copy of the web's messages (pnpm mobile:messages)", () => {
  it.each(LOCALES)("is what the web says now, namespace by namespace (%s)", (locale) => {
    const web = JSON.parse(readFileSync(join(WEB, `${locale}.json`), "utf8")) as Tree;
    const copy = JSON.parse(
      readFileSync(join(__dirname, "messages", `web.${locale}.json`), "utf8"),
    ) as Tree;
    expect(Object.keys(copy).sort()).toEqual([...namespaces].sort());
    for (const name of namespaces) expect(copy[name], name).toEqual(web[name]);
  });
});

describe("the language", () => {
  it.each([
    [["nl-NL", "en-GB"], "nl"],
    [["nl-BE"], "nl"],
    [["de-DE", "nl-NL"], "nl"],
    [["en-US", "nl-NL"], "en"],
    [["fr-FR"], "en"],
    [[], "en"],
    [[null, "nl"], "nl"],
  ] as const)("is the first one the app speaks: %j gives %s", (tags, expected) => {
    expect(pickLocale(tags)).toBe(expected);
  });
});
