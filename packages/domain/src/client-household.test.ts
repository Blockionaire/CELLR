import { describe, expect, it } from "vitest";
import { sendsHousehold } from "./client-household";

describe("which requests name the household they are meant for (R-NAT-7)", () => {
  it("every write that depends on the active household, a new route's included", () => {
    for (const [method, path] of [
      ["POST", "/wines"],
      ["PATCH", "/wines/w1"],
      ["PUT", "/wines/w1/favorite"],
      ["POST", "/bottles"],
      ["POST", "/bottles/lookup"],
      ["PATCH", "/bottles/b1"],
      ["PUT", "/bottles/b1/tasting"],
      ["DELETE", "/bottles/b1/tasting"],
      ["PUT", "/tastings/t1/review"],
      ["POST", "/scans"],
      ["POST", "/scan-sessions"],
      ["POST", "/scan-sessions/s1/complete"],
      ["POST", "/storage"],
      ["PATCH", "/storage/p1"],
      ["DELETE", "/storage/p1"],
      ["POST", "/smart-cellar/bottles/b1/move"],
      ["POST", "/wishlist"],
      ["DELETE", "/wishlist/x1"],
      ["PUT", "/cellar/v1/photo"],
      ["POST", "/images"],
      ["POST", "/import/wijnkelder"],
      ["POST", "/a-route-added-later"],
      ["post", "/bottles?x=1"],
    ])
      expect(sendsHousehold(method!, path!), `${method} ${path}`).toBe(true);
  });

  it("not a read, and not a write about the person or about which household is active", () => {
    for (const [method, path] of [
      ["GET", "/bottles"],
      ["HEAD", "/cellar"],
      ["PATCH", "/me"],
      ["DELETE", "/me"],
      ["PUT", "/me/avatar"],
      ["POST", "/auth/sign-out"],
      ["POST", "/feedback"],
      ["POST", "/events"],
      ["POST", "/push"],
      ["POST", "/friends"],
      ["PUT", "/sharing"],
      ["POST", "/blocks"],
      ["PUT", "/catalog-contribution"],
      ["DELETE", "/blocks/u2"],
      ["POST", "/reports"],
      ["PUT", "/households/active"],
      ["POST", "/households"],
      ["POST", "/households/join"],
      ["DELETE", "/households/h1/members/u1"],
      ["PUT", "/households/active?x=1"],
    ])
      expect(sendsHousehold(method!, path!), `${method} ${path}`).toBe(false);
  });

  it("a path that only starts like a person's write is a household write", () => {
    expect(sendsHousehold("POST", "/meals")).toBe(true);
    expect(sendsHousehold("POST", "/households-x")).toBe(true);
  });
});
