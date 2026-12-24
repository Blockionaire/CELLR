import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/env", () => ({ isOnVercel: () => false }));
const log = vi.hoisted(() => ({ logWarn: vi.fn() }));
vi.mock("@/server/log", () => log);
const { clientSource } = await import("./client-source");

const VERCEL = true;
const req = (headers: Record<string, string>) =>
  new Request("https://cellr.test/api/v1/auth/pin", { method: "POST", headers });

describe("clientSource", () => {
  it("trusts no header off Vercel", () => {
    expect(clientSource(req({ "x-vercel-forwarded-for": "192.0.2.1" }), false)).toBeNull();
    expect(clientSource(req({ "x-vercel-forwarded-for": "192.0.2.1" }))).toBeNull();
  });

  it("on Vercel reads x-vercel-forwarded-for only, its first entry", () => {
    expect(clientSource(req({ "x-vercel-forwarded-for": "192.0.2.1" }), VERCEL)).toBe(
      "v4:192.0.2.1",
    );
    expect(clientSource(req({ "x-vercel-forwarded-for": " 192.0.2.1 , 10.0.0.1" }), VERCEL)).toBe(
      "v4:192.0.2.1",
    );
    expect(
      clientSource(req({ "x-forwarded-for": "192.0.2.1", "x-real-ip": "192.0.2.1" }), VERCEL),
    ).toBe("unknown");
  });

  it("reduces an IPv6 address to its /64, however it is written", () => {
    const one = "v6:2001:db8:85a3:0::/64";
    for (const address of [
      "2001:db8:85a3::8a2e:370:7334",
      "2001:0db8:85a3:0000:0000:8a2e:0370:7334",
      "2001:DB8:85A3:0:ffff:ffff:ffff:ffff",
      "[2001:db8:85a3::1]",
      "2001:db8:85a3::1%eth0",
      "2001:db8:85a3::",
    ]) {
      expect(clientSource(req({ "x-vercel-forwarded-for": address }), VERCEL), address).toBe(one);
    }
    expect(clientSource(req({ "x-vercel-forwarded-for": "2001:db8:85a4::1" }), VERCEL)).not.toBe(
      one,
    );
    expect(clientSource(req({ "x-vercel-forwarded-for": "::1" }), VERCEL)).toBe("v6:0:0:0:0::/64");
  });

  it("says once per server instance that the platform names no usable address, never the value", async () => {
    vi.resetModules();
    log.logWarn.mockClear();
    const fresh = await import("./client-source");
    fresh.clientSource(req({ "x-vercel-forwarded-for": "192.0.2.1" }), VERCEL);
    fresh.clientSource(req({}), false);
    expect(log.logWarn).not.toHaveBeenCalled();
    fresh.clientSource(req({ "x-vercel-forwarded-for": "hello" }), VERCEL);
    fresh.clientSource(req({}), VERCEL);
    expect(log.logWarn.mock.calls).toEqual([["client_source_unusable", { reason: "unreadable" }]]);
  });

  it("reads an IPv4-mapped IPv6 address as its IPv4 address", () => {
    expect(clientSource(req({ "x-vercel-forwarded-for": "::ffff:192.0.2.1" }), VERCEL)).toBe(
      "v4:192.0.2.1",
    );
  });

  it("puts every unreadable value in one shared bucket, never a fresh one per value", () => {
    for (const value of [
      "999.1.1.1",
      "1.2.3",
      "hello",
      "1::2::3",
      "2001:db8::g",
      "1:2:3:4:5:6:7:8:9",
    ]) {
      expect(clientSource(req({ "x-vercel-forwarded-for": value }), VERCEL), value).toBe(
        "unreadable",
      );
    }
  });
});
