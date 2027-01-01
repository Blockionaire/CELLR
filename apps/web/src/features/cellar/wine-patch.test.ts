import { readFileSync } from "node:fs";
import { RED_GRAPES, TOO_MANY_GRAPES, UpdateWineSchema, type WineDetail } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { grapesToTell, winePatch, type WineForm } from "./wine-patch";

const wine = {
  id: "w1",
  producer: "Maison Alpha",
  name: "Cuvée Alpha",
  type: "red",
  countryCode: "FR",
  region: "Bordeaux",
  appellation: null,
  grapes: ["Syrah"],
} as WineDetail;
const formOf = (w: WineDetail): WineForm => ({
  name: w.name,
  region: w.region ?? "",
  country: w.countryCode ?? "",
  appellation: w.appellation ?? "",
  grapes: w.grapes?.join(", ") ?? "",
});
const sheet = readFileSync(new URL("./edit-sheet.tsx", import.meta.url), "utf8");

describe("the edit sheet's wine", () => {
  it("sends only what changed", () => {
    expect(winePatch(wine, formOf(wine))).toEqual({});
    expect(winePatch(wine, { ...formOf(wine), region: "Médoc", country: "" })).toEqual({
      region: "Médoc",
      countryCode: null,
    });
    expect(winePatch(wine, { ...formOf(wine), grapes: "" })).toEqual({
      grapes: [],
      grapesRemoved: ["Syrah"],
    });
  });

  it("sends another producer with the one the person saw, and only where it can be corrected", () => {
    const own = { ...wine, producerEditable: true };
    expect(winePatch(own, { ...formOf(own), producer: " Maison Alpha " })).toEqual({});
    expect(winePatch(own, { ...formOf(own), producer: "Maison Beta" })).toEqual({
      producer: "Maison Beta",
      producerWas: "Maison Alpha",
    });
    expect(winePatch(wine, { ...formOf(wine), producer: "Maison Beta" })).toEqual({});
  });

  it("compares with the wine as the form opened: another member's grape is not taken off", () => {
    // meanwhile somebody added Merlot; this person changes the region, or adds a grape
    expect(winePatch(wine, { ...formOf(wine), region: "Médoc" })).toEqual({ region: "Médoc" });
    expect(winePatch(wine, { ...formOf(wine), grapes: "Syrah, Malbec" })).toEqual({
      grapes: ["Syrah", "Malbec"],
    });
    expect(sheet).toContain("const [wine] = useState(detail.wine);");
    expect(sheet).toContain("winePatch(wine, {");
  });

  it("one grape too many is refused in words; a wine that has more already is left alone", () => {
    const twenty = RED_GRAPES.slice(0, 20);
    const full = { ...wine, grapes: [...twenty] };
    const patch = winePatch(full, {
      ...formOf(full),
      grapes: ["Zweigelt", ...twenty].join(", "),
    });
    expect(patch).not.toHaveProperty("grapesRemoved");
    expect(UpdateWineSchema.safeParse(patch).error?.issues[0]?.message).toBe(TOO_MANY_GRAPES);
    const over = { ...wine, grapes: [...twenty, "Zweigelt"] };
    expect(winePatch(over, { ...formOf(over), name: "Renamed" })).toEqual({ name: "Renamed" });
  });

  it("a grape that cannot be saved is told before the rest is", () => {
    expect(grapesToTell(wine, "Syrah")).toBe(false);
    expect(grapesToTell(wine, "Onbekend")).toBe(true);
    expect(sheet).toMatch(/toldGrapes !== grapes && grapesToTell\(wine, grapes\)/);
    expect(sheet).toContain("told={toldGrapes === grapes}");
  });
});
