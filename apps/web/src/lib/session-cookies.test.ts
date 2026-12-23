import { describe, expect, it } from "vitest";
import { isPlainLocal, sessionCookieOptions, withEveryChunk } from "./session-cookies";

const SET = { path: "/", httpOnly: true, maxAge: 400 * 24 * 60 * 60 };
const REMOVE = { path: "/", httpOnly: true, maxAge: 0 };

describe("sessionCookieOptions: HttpOnly always, Secure but on plain http to this machine", () => {
  it.each([
    ["https", "cellr.example"],
    ["https:", "cellr.example"],
    ["https", "localhost:3000"], // a tunnel or Codespaces in front of localhost
    [null, "cellr.example"], // an unknown protocol counts as https
    [null, null],
    ["http", "192.168.1.20:3000"], // a LAN address over http: Secure, so the browser keeps it only over https
    ["http", "cellr.example"],
    ["https,http", "localhost:3000"], // the first proxy's word
  ])("Secure for %s on %s", (protocol, host) => {
    expect(sessionCookieOptions({ protocol, host })).toEqual({
      path: "/",
      sameSite: "lax",
      httpOnly: true,
      secure: true,
    });
  });

  it.each([
    ["http", "localhost:3000"],
    ["http:", "localhost"],
    ["http", "127.0.0.1:3200"],
    ["http", "[::1]:3000"],
    ["HTTP", "LOCALHOST:3000"],
  ])("not Secure for %s on %s (next dev, the e2e runs)", (protocol, host) => {
    expect(isPlainLocal({ protocol, host })).toBe(true);
    expect(sessionCookieOptions({ protocol, host }).secure).toBe(false);
    expect(sessionCookieOptions({ protocol, host }).httpOnly).toBe(true);
  });
});

describe("withEveryChunk: a session write goes out whole, nothing else is ever written", () => {
  const current = [
    { name: "sb-project-auth-token.0", value: "base64-old0" },
    { name: "sb-project-auth-token.1", value: "same-tail" },
    { name: "locale", value: "nl" },
  ];

  it("a refresh that changed one chunk also writes the unchanged one, with its value and the same options", () => {
    const toSet = [{ name: "sb-project-auth-token.0", value: "base64-new0", options: SET }];
    expect(withEveryChunk(toSet, current)).toEqual([
      { name: "sb-project-auth-token.0", value: "base64-new0", options: SET },
      { name: "sb-project-auth-token.1", value: "same-tail", options: SET },
    ]);
  });

  it("a session that now fits in one cookie gets none of the old chunks back, even one not removed", () => {
    // @supabase/ssr removes both old chunks; even with one removal missing, nothing of the old session is added
    const toSet = [
      { name: "sb-project-auth-token.1", value: "", options: REMOVE },
      { name: "sb-project-auth-token", value: "base64-short", options: SET },
    ];
    expect(withEveryChunk(toSet, current)).toEqual(toSet);
  });

  it("a chunk the new chunked session does not have is a removal, and stays one", () => {
    const three = [...current, { name: "sb-project-auth-token.2", value: "old-extra" }];
    const toSet = [
      { name: "sb-project-auth-token.2", value: "", options: REMOVE },
      { name: "sb-project-auth-token.0", value: "base64-new0", options: SET },
    ];
    expect(withEveryChunk(toSet, three)).toEqual([
      ...toSet,
      { name: "sb-project-auth-token.1", value: "same-tail", options: SET },
    ]);
  });

  it("a sign-out (removals only) adds nothing", () => {
    const toSet = [
      { name: "sb-project-auth-token.0", value: "", options: REMOVE },
      { name: "sb-project-auth-token.1", value: "", options: REMOVE },
    ];
    expect(withEveryChunk(toSet, current)).toEqual(toSet);
  });

  it("nothing to write stays nothing: a request's cookies are never written on their own", () => {
    expect(withEveryChunk([], current)).toEqual([]);
  });

  it("leaves other cookies and other items alone", () => {
    const toSet = [{ name: "sb-project-auth-token-code-verifier", value: "v", options: SET }];
    expect(withEveryChunk(toSet, current)).toEqual(toSet);
    expect(withEveryChunk([{ name: "locale", value: "en", options: SET }], current)).toEqual([
      { name: "locale", value: "en", options: SET },
    ]);
  });
});
