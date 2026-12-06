import { describe, expect, it } from "vitest";
import { bulkPolicyIn, scanGateIn } from "./scan-bulk-gate";

describe("the bulk scan gate", () => {
  it("is open when nothing is set: today's behaviour", () => {
    expect(bulkPolicyIn({})).toBe("open");
    expect(bulkPolicyIn({ CELLR_BULK_SCAN: "" })).toBe("open");
    expect(bulkPolicyIn({ CELLR_BULK_SCAN: "   " })).toBe("open");
    expect(scanGateIn({})).toEqual({ policy: "open", introAllowance: 0, allowances: {} });
  });

  it("reads open and premium, whatever the case or the spaces", () => {
    expect(bulkPolicyIn({ CELLR_BULK_SCAN: " Open " })).toBe("open");
    expect(bulkPolicyIn({ CELLR_BULK_SCAN: "premium" })).toBe("premium");
    expect(bulkPolicyIn({ CELLR_BULK_SCAN: "PREMIUM" })).toBe("premium");
  });

  it("fails closed on a value it does not know: someone meant to restrict it", () => {
    for (const raw of ["premuim", "paid", "1", "true", "off", "closed", "free", "0"])
      expect(bulkPolicyIn({ CELLR_BULK_SCAN: raw }), raw).toBe("premium");
  });

  it("gives no intro batches unless a sane number says so", () => {
    for (const raw of [undefined, "", "lots", "-1", "2.5"])
      expect(
        scanGateIn({ CELLR_BULK_SCAN: "premium", CELLR_BULK_SCAN_INTRO_BATCHES: raw })
          .introAllowance,
        String(raw),
      ).toBe(0);
    expect(scanGateIn({ CELLR_BULK_SCAN_INTRO_BATCHES: "3" }).introAllowance).toBe(3);
    expect(scanGateIn({ CELLR_BULK_SCAN_INTRO_BATCHES: "100000" }).introAllowance).toBe(100);
  });

  it("takes an allowance per plan, clamped; nonsense leaves the default in place", () => {
    expect(
      scanGateIn({ CELLR_SCAN_ALLOWANCE_FREE: "20", CELLR_SCAN_ALLOWANCE_PREMIUM: "120" })
        .allowances,
    ).toEqual({ free: 20, premium: 120 });
    expect(
      scanGateIn({ CELLR_SCAN_ALLOWANCE_FREE: "unlimited", CELLR_SCAN_ALLOWANCE_PREMIUM: "0" })
        .allowances,
    ).toEqual({});
    expect(scanGateIn({ CELLR_SCAN_ALLOWANCE_PREMIUM: "99999" }).allowances).toEqual({
      premium: 500,
    });
  });
});
