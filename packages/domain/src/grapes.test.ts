import { describe, expect, it } from "vitest";
// First, as in the index: the two files import each other.
import { UpdateWineSchema } from "./cellar";
import {
  grapeNamed,
  grapeNotes,
  grapesEdit,
  MAX_GRAPES,
  readGrapes,
  RED_GRAPES,
  splitGrapes,
  TOO_MANY_GRAPES,
} from "./grapes";

describe("grapeNamed", () => {
  it.each([
    ["Syrah", "Syrah"],
    ["SHIRAZ", "Syrah"],
    ["gruner veltliner", "Grüner Veltliner"],
    ["Spätburgunder", "Pinot Noir"],
    ["Pinot Nero", "Pinot Noir"],
    ["Mataro", "Mourvèdre"],
    ["Merlot 60%", "Merlot"],
    ["60 % Merlot", "Merlot"],
    ["Merlot (12,5%)", "Merlot"],
    // the table has both names: each stays what it is
    ["Garnacha", "Garnacha"],
    ["Grenache", "Grenache"],
    ["Pinot Grigio", "Pinot Grigio"],
  ])("%s is kept as %s", (written, name) => {
    expect(grapeNamed(written)).toBe(name);
  });

  it.each(["Cabernet", "Malvasia Nera", "Saperavi", "Calabrese", "Merlott", "", "60%"])(
    "%s is not a grape it knows",
    (written) => {
      expect(grapeNamed(written)).toBeNull();
    },
  );
});

describe("readGrapes", () => {
  it("says what is saved, under which name, and what it does not know", () => {
    expect(readGrapes("Shiraz 60%, Viognier & Saperavi")).toEqual({
      names: ["Syrah", "Viognier"],
      renamed: [{ written: "Shiraz", name: "Syrah" }],
      unknown: ["Saperavi"],
    });
  });

  it("keeps a grape once, whatever it is called, and capitals are not another name", () => {
    expect(readGrapes(["syrah", "Shiraz", "SYRAH"])).toEqual({
      names: ["Syrah"],
      renamed: [{ written: "Shiraz", name: "Syrah" }],
      unknown: [],
    });
  });

  it("has nothing to say about nothing", () => {
    const nothing = { names: [], renamed: [], unknown: [] };
    expect(readGrapes("")).toEqual(nothing);
    expect(readGrapes([" ", "100%"])).toEqual(nothing);
  });

  it("keeps at most as many as a wine can have", () => {
    expect(readGrapes([...RED_GRAPES]).names).toHaveLength(MAX_GRAPES);
  });
});

it("splits what a person types", () => {
  expect(splitGrapes("Syrah, Grenache en Mourvèdre / Cinsault\nCarignan (12,5%)")).toEqual([
    "Syrah",
    "Grenache",
    "Mourvèdre",
    "Cinsault",
    "Carignan",
  ]);
});

describe("an edit of a wine's grapes", () => {
  it("is nothing when the person changed nothing, also with a grape this version does not know", () => {
    for (const [kept, text] of [
      [["Merlot", "Malbec"], "Malbec, Merlot"],
      [["Syrah"], "shiraz"],
      [["Mourvedre"], "Mourvèdre"],
      [["Merlot", "Nieuwe Druif"], "Merlot, Nieuwe Druif"],
      [[], ""],
    ] as const)
      expect(grapesEdit(kept, text)).toEqual({ patch: null, held: [] });
  });

  it("names what was taken out apart from what is there", () => {
    expect(grapesEdit(["Merlot", "Syrah"], "Merlot")).toEqual({
      patch: { grapes: ["Merlot"], grapesRemoved: ["Syrah"] },
      held: [],
    });
    expect(grapesEdit(["Merlot"], "Malbec").patch).toEqual({
      grapes: ["Malbec"],
      grapesRemoved: ["Merlot"],
    });
    expect(grapesEdit(["Merlot"], " ").patch).toEqual({ grapes: [], grapesRemoved: ["Merlot"] });
    expect(grapesEdit(["Merlot"], "Merlot, Malbec").patch).toEqual({
      grapes: ["Merlot", "Malbec"],
    });
  });

  it("keeps a grape this version does not know, and takes it out when the person does", () => {
    const kept = ["Merlot", "Nieuwe Druif"];
    expect(grapesEdit(kept, "Merlot, Nieuwe Druif, Malbec").patch).toEqual({
      grapes: ["Merlot", "Nieuwe Druif", "Malbec"],
    });
    expect(grapesEdit(kept, "Merlot").patch).toEqual({
      grapes: ["Merlot"],
      grapesRemoved: ["Nieuwe Druif"],
    });
  });

  it("takes nothing out for a grape we do not know", () => {
    expect(grapesEdit(["Merlot"], "Onbekend")).toEqual({ patch: null, held: ["Merlot"] });
    expect(grapesEdit(["Merlot", "Syrah"], "Syrah, Malbec, Onbekend")).toEqual({
      patch: { grapes: ["Merlot", "Syrah", "Malbec"] },
      held: ["Merlot"],
    });
  });

  const twenty = RED_GRAPES.slice(0, MAX_GRAPES);
  const [one, two] = RED_GRAPES.slice(MAX_GRAPES);

  it("sees one grape too many: nothing is cut off and nothing is taken for removed", () => {
    // typed in front of twenty: the last one is not "taken out"
    const { patch } = grapesEdit(twenty, [one, ...twenty].join(", "));
    expect(patch).toEqual({ grapes: [...twenty, one] });
    expect(UpdateWineSchema.safeParse(patch).error?.issues[0]?.message).toBe(TOO_MANY_GRAPES);
    // one in the place of another still fits
    const swapped = grapesEdit(twenty, [one, ...twenty.slice(1)].join(", ")).patch;
    expect(swapped?.grapesRemoved).toEqual([twenty[0]]);
    expect(UpdateWineSchema.safeParse(swapped).success).toBe(true);
  });

  it("leaves a wine that has more already alone, and lets one be taken out", () => {
    const more = [...twenty, one!, two!];
    expect(grapesEdit(more, more.join(", "))).toEqual({ patch: null, held: [] });
    expect(grapesEdit(more, [...more].reverse().join(", ")).patch).toBeNull();
    const fewer = grapesEdit(more, more.slice(1).join(", ")).patch;
    expect(fewer).toEqual({ grapesRemoved: [more[0]] });
    expect(UpdateWineSchema.safeParse(fewer).success).toBe(true);
    expect(UpdateWineSchema.safeParse(grapesEdit(more, "").patch).success).toBe(true);
  });

  it("is told under the field: a grape the wine has is never called unknown", () => {
    expect(grapeNotes("Merlot, Nieuwe Druif, Onbekend", false, ["Nieuwe Druif"]).unknown).toEqual([
      "Onbekend",
    ]);
  });
});
