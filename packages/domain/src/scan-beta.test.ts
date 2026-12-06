import { describe, expect, it } from "vitest";
import { NO_FEATURES, parseFeatures } from "./features";
import { NO_SCAN_BETA, parseScanBeta, scanSwitchesFor } from "./scan-beta";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const OFF = { scan_resolver: false, scan_record_text: false };

describe("the scanner beta: named people only, fails closed", () => {
  it("nothing is on without both settings", () => {
    for (const [ids, sw] of [
      [undefined, undefined],
      [A, undefined],
      [A, ""],
      [undefined, "scan_resolver"],
      ["", "scan_resolver"],
    ] as const)
      expect(parseScanBeta(ids, sw)).toBe(NO_SCAN_BETA);
  });

  it("one malformed id empties the whole list (like the admin list)", () => {
    expect(parseScanBeta(`${A},not-a-user`, "scan_resolver")).toBe(NO_SCAN_BETA);
  });

  it("only the two scanner switches count; record text never without the resolver", () => {
    expect(parseScanBeta(A, "wine_search,community_reviews,all")).toBe(NO_SCAN_BETA);
    expect(parseScanBeta(A, "scan_record_text")).toBe(NO_SCAN_BETA);
    expect([...parseScanBeta(A, " Scan_Resolver , scan_record_text ").switches].sort()).toEqual([
      "scan_record_text",
      "scan_resolver",
    ]);
  });

  it("a person on the list gets the beta's switches; everyone else keeps the deployment's", () => {
    const beta = parseScanBeta(`${A}, ${B.toUpperCase()}`, "scan_resolver");
    expect(scanSwitchesFor(NO_FEATURES, A, beta)).toEqual({
      scan_resolver: true,
      scan_record_text: false,
    });
    expect(scanSwitchesFor(NO_FEATURES, B, beta)).toEqual({
      scan_resolver: true,
      scan_record_text: false,
    });
    expect(scanSwitchesFor(NO_FEATURES, "33333333-3333-4333-8333-333333333333", beta)).toEqual(OFF);
    for (const nobody of [null, undefined, "", "not-a-user"])
      expect(scanSwitchesFor(NO_FEATURES, nobody, beta)).toEqual(OFF);
  });

  it("with both switches, the beta gets the database-first record route too", () => {
    const beta = parseScanBeta(A, "scan_resolver,scan_record_text");
    expect(scanSwitchesFor(NO_FEATURES, A, beta)).toEqual({
      scan_resolver: true,
      scan_record_text: true,
    });
  });

  it("the beta only adds: the deployment's own switches stay on for everyone", () => {
    const flags = parseFeatures("scan_resolver");
    expect(scanSwitchesFor(flags, B, NO_SCAN_BETA)).toEqual({
      scan_resolver: true,
      scan_record_text: false,
    });
    expect(scanSwitchesFor(flags, A, parseScanBeta(A, "scan_resolver,scan_record_text"))).toEqual({
      scan_resolver: true,
      scan_record_text: true,
    });
  });

  it("without the beta the switches are exactly CELLR_FEATURES' (no change for production as it is)", () => {
    for (const raw of [
      undefined,
      "catalog_ratings,sources_panel,wine_search",
      "all",
      "scan_resolver,scan_record_text",
    ]) {
      const flags = parseFeatures(raw);
      expect(scanSwitchesFor(flags, A, NO_SCAN_BETA)).toEqual({
        scan_resolver: flags.scan_resolver,
        scan_record_text: flags.scan_record_text,
      });
    }
  });
});
