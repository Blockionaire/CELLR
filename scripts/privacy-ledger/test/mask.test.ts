import { describe, expect, it } from "vitest";
import { mask } from "../src/mask";

describe("mask (counts only)", () => {
  it("masks ids, subjects, addresses, connections, hosts, ips and quoted values", () => {
    const line =
      "failed for 7f1c2b4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f at postgresql://u:p@db.example.com:5432/x host=10.1.2.3 " +
      'mail joost@example.com "secret" ' +
      "a".repeat(64) +
      " DETAIL: Key (id)=(x)";
    const out = mask(line);
    expect(out).not.toMatch(/7f1c2b4e|example\.com|joost|10\.1\.2\.3|secret|aaaaaaaa/);
    expect(out).toMatch(/<id>/);
    expect(out).toMatch(/<connection>/);
    expect(out).toMatch(/<hmac>/);
  });
  it("leaves counts and words alone", () => {
    expect(mask("planned: account 2, file 7")).toBe("planned: account 2, file 7");
  });
});
