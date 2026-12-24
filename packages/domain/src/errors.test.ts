import { describe, expect, it } from "vitest";
import {
  DomainError,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  ERROR_MESSAGES,
  isDomainError,
  ownErrorOf,
  parseRateLimitInfo,
} from "./errors";

describe("DomainError", () => {
  it("carries a code and defaults to non-retryable", () => {
    const e = new DomainError("FORBIDDEN");
    expect(isDomainError(e)).toBe(true);
    expect(e.code).toBe("FORBIDDEN");
    expect(e.retryable).toBe(false);
  });
  it("uses the human default message unless given one", () => {
    expect(new DomainError("NOT_FOUND").message).toBe(ERROR_MESSAGES.NOT_FOUND);
    expect(new DomainError("CONFLICT", "custom").message).toBe("custom");
  });
  it("keeps the cause for logging", () => {
    const cause = new Error("db down");
    const e = new DomainError("INTERNAL", "boom", { retryable: true, cause });
    expect(e.cause).toBe(cause);
    expect(e.retryable).toBe(true);
  });
  it("is not confused with a plain Error", () => {
    expect(isDomainError(new Error("x"))).toBe(false);
  });
});

describe("error contract", () => {
  it("every code has a status and a message", () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(ERROR_MESSAGES[code].length).toBeGreaterThan(10);
    }
  });
  it("messages never leak technical jargon", () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_MESSAGES[code]).not.toMatch(
        /\b(500|404|403|401|exception|null|undefined|sql|postgres|supabase|jwt)\b/i,
      );
    }
  });
});

describe("rate limit details", () => {
  const info = { name: "uploads", max: 500, windowSeconds: 3600, retryAfterSeconds: 120 };
  it("travel with a RATE_LIMITED error", () => {
    expect(
      new DomainError("RATE_LIMITED", undefined, { retryable: true, limit: info }).limit,
    ).toEqual(info);
    expect(new DomainError("RATE_LIMITED").limit).toBeNull();
  });
  it("are read back from a body only when well formed", () => {
    expect(parseRateLimitInfo(info)).toEqual(info);
    expect(parseRateLimitInfo({ ...info, retryAfterSeconds: null })).toEqual({
      ...info,
      retryAfterSeconds: null,
    });
    for (const bad of [
      null,
      "uploads",
      { ...info, name: "Up loads" },
      { ...info, max: 0 },
      { ...info, windowSeconds: 1.5 },
      { ...info, retryAfterSeconds: -1 },
      { ...info, retryAfterSeconds: "soon" },
    ])
      expect(parseRateLimitInfo(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe("whose error an answer is", () => {
  it("ours: a code of ours, with what the body says", () => {
    const body = { error: { code: "CONFLICT", message: "Taken.", retryable: true } };
    expect(ownErrorOf(409, body)).toEqual({
      code: "CONFLICT",
      message: "Taken.",
      retryable: true,
      limit: null,
    });
    expect(ownErrorOf(422, { error: { code: "VALIDATION" } })).toEqual({
      code: "VALIDATION",
      message: "",
      retryable: null,
      limit: null,
    });
    const limit = { name: "uploads" };
    expect(ownErrorOf(429, { error: { code: "RATE_LIMITED", limit } })?.limit).toBe(limit);
  });
  it("every code of ours is read back from the status it is sent with", () => {
    for (const code of ERROR_CODES)
      expect(ownErrorOf(ERROR_HTTP_STATUS[code], { error: { code } })?.code).toBe(code);
  });
  it("not ours: the hosting platform's own errors, which have the same shape", () => {
    for (const status of [404, 413, 429, 500, 502, 503, 504])
      expect(
        ownErrorOf(status, { error: { code: String(status), message: "A platform's sentence" } }),
      ).toBeNull();
  });
  it("not ours: a refusal's code on a server error", () => {
    for (const code of ["NOT_FOUND", "CONFLICT", "RATE_LIMITED"])
      expect(ownErrorOf(502, { error: { code, message: "x" } }), code).toBeNull();
  });
  it("not ours: anything else", () => {
    for (const body of [
      null,
      undefined,
      "x",
      1,
      {},
      { error: null },
      { error: "x" },
      { error: [] },
    ])
      expect(ownErrorOf(500, body), JSON.stringify(body)).toBeNull();
    for (const code of [undefined, null, 504, "", "toString", "NETWORK"])
      expect(ownErrorOf(500, { error: { code } }), String(code)).toBeNull();
  });
});
