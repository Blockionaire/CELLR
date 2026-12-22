import { describe, expect, it } from "vitest";
import {
  SESSION_COOKIE_OPTIONS,
  UPGRADED_MARKER,
  UPGRADE_MARGIN_SECONDS,
  sessionCookiesToUpgrade,
} from "./session-cookies";

const NOW = 1_800_000_000;
const chunks = [
  { name: "sb-project-auth-token.0", value: "base64-aaa" },
  { name: "sb-project-auth-token.1", value: "bbb" },
];
const others = [
  { name: "locale", value: "nl" },
  { name: "cellr-view", value: "3d" },
];
const input = (over: Partial<Parameters<typeof sessionCookiesToUpgrade>[0]> = {}) => ({
  sent: [...chunks, ...others],
  written: new Set<string>(),
  refreshed: false,
  expiresAt: NOW + 3600,
  nowSeconds: NOW,
  ...over,
});

describe("session cookie options", () => {
  it("are HttpOnly and otherwise @supabase/ssr's defaults, so an existing cookie is replaced in place", () => {
    expect(SESSION_COOKIE_OPTIONS).toEqual({ path: "/", sameSite: "lax", httpOnly: true });
  });
});

describe("sessionCookiesToUpgrade", () => {
  it("writes every session cookie the browser sent again, and only those, then marks the browser", () => {
    expect(sessionCookiesToUpgrade(input())).toEqual({ rewrite: chunks, mark: true });
  });

  it("covers one unchunked cookie and the sign-in's code verifier", () => {
    const sent = [
      { name: "sb-localhost-auth-token", value: "x" },
      { name: "sb-localhost-auth-token-code-verifier", value: "v" },
    ];
    expect(sessionCookiesToUpgrade(input({ sent }))).toEqual({ rewrite: sent, mark: true });
  });

  it("does nothing once the browser is marked, or without a session cookie", () => {
    const marked = [...chunks, { name: UPGRADED_MARKER, value: "1" }];
    expect(sessionCookiesToUpgrade(input({ sent: marked }))).toEqual({ rewrite: [], mark: false });
    expect(sessionCookiesToUpgrade(input({ sent: others }))).toEqual({ rewrite: [], mark: false });
  });

  it("waits while the token is close to a refresh another request could be making", () => {
    expect(sessionCookiesToUpgrade(input({ expiresAt: NOW + UPGRADE_MARGIN_SECONDS }))).toBeNull();
    expect(sessionCookiesToUpgrade(input({ expiresAt: NOW + 60 }))).toBeNull();
  });

  it("waits without a valid session (nothing worth keeping is rewritten)", () => {
    expect(sessionCookiesToUpgrade(input({ expiresAt: null }))).toBeNull();
    expect(sessionCookiesToUpgrade(input({ expiresAt: null, refreshed: true }))).toBeNull();
  });

  it("after a refresh in this request: only the chunks it did not write, whose value is unchanged", () => {
    const written = new Set(["sb-project-auth-token.0"]);
    expect(
      sessionCookiesToUpgrade(input({ refreshed: true, written, expiresAt: NOW + 3600 })),
    ).toEqual({ rewrite: [chunks[1]], mark: true });
  });
});
