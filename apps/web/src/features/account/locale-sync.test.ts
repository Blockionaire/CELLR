import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetLocale, rememberLocale } from "@/i18n/client";
import { pickLocale } from "@/i18n/config";
import { followProfile } from "./locale-sync";

/** A browser's cookies and session storage, as far as the language uses them. */
function browser({ cookies = true } = {}) {
  const jar = new Map<string, string>();
  const session = new Map<string, string>();
  vi.stubGlobal("document", {
    set cookie(text: string) {
      if (!cookies) return;
      const [pair = "", ...rest] = text.split("; ");
      const [name = "", value = ""] = pair.split("=");
      if (rest.includes("max-age=0")) jar.delete(name);
      else jar.set(name, value);
    },
  });
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => session.get(key) ?? null,
    setItem: (key: string, value: string) => void session.set(key, value),
    removeItem: (key: string) => void session.delete(key),
  });
  /** The page as the server makes it: the cookie, else the browser's own language (i18n/request.ts). */
  const page = (acceptLanguage: string) => jar.get("locale") ?? pickLocale(acceptLanguage);
  return { page };
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe("the website speaks the language of the account", () => {
  it("follows the profile, again after each change made elsewhere", () => {
    const { page } = browser();
    expect(page("en")).toBe("en");
    expect(followProfile("nl", page("en"))).toBe(true);
    expect(page("en")).toBe("nl");
    expect(followProfile("nl", page("en"))).toBe(false);
    // the app changed it back, and back again
    expect(followProfile("en", page("en"))).toBe(true);
    expect(followProfile("en", page("en"))).toBe(false);
    expect(followProfile("nl", page("en"))).toBe(true);
    expect(page("en")).toBe("nl");
  });

  it("a browser without cookies is not reloaded for ever", () => {
    const { page } = browser({ cookies: false });
    expect(followProfile("nl", page("en"))).toBe(true);
    expect(followProfile("nl", page("en"))).toBe(false);
  });

  it("does nothing for a language CELLR does not speak", () => {
    const { page } = browser();
    expect(followProfile("de", page("nl"))).toBe(false);
    expect(page("nl")).toBe("nl");
  });

  it("signed out the browser's own language decides again, for whoever signs up next", () => {
    const { page } = browser();
    rememberLocale("nl");
    expect(page("en-GB,en;q=0.9")).toBe("nl");
    forgetLocale();
    expect(page("en-GB,en;q=0.9")).toBe("en");
    expect(page("nl-BE,nl;q=0.9,en;q=0.8")).toBe("nl");
  });
});
