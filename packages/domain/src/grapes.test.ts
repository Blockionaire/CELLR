import { describe, expect, it } from "vitest";
import {
  GRAPE_ALIASES,
  grapeNamed,
  MAX_GRAPES,
  readGrapes,
  RED_GRAPES,
  sameGrapes,
  splitGrapes,
  WHITE_GRAPES,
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
    ["Marselan", "Marselan"],
    ["Fernao Pires", "Fernão Pires"],
    ["Petite Sirah", "Durif"],
    ["Listan Prieto", "País"],
    ["Muscat blanc a petits grains", "Muscat"],
    ["OKUZGOZU", "Öküzgözü"],
  ])("%s is kept as %s", (written, name) => {
    expect(grapeNamed(written)).toBe(name);
  });

  it.each(["Cabernet", "Malvasia Nera", "Zwartepracht", "Calabrese", "Merlott", "", "60%"])(
    "%s is not a grape it knows",
    (written) => {
      expect(grapeNamed(written)).toBeNull();
    },
  );
});

it("reads every name of the list as itself, and no other name means two grapes", () => {
  for (const name of [...RED_GRAPES, ...WHITE_GRAPES]) {
    expect(splitGrapes(name)).toEqual([name]);
    expect(grapeNamed(name)).toBe(name);
  }
  for (const [name, others] of Object.entries(GRAPE_ALIASES))
    for (const other of others) expect([other, grapeNamed(other)]).toEqual([other, name]);
});

describe("readGrapes", () => {
  it("says what is saved, under which name, and what it does not know", () => {
    expect(readGrapes("Shiraz 60%, Viognier & Zwartepracht")).toEqual({
      names: ["Syrah", "Viognier"],
      renamed: [{ written: "Shiraz", name: "Syrah" }],
      unknown: ["Zwartepracht"],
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

it("compares lists whatever the order", () => {
  expect(sameGrapes(["Merlot", "Malbec"], ["Malbec", "Merlot"])).toBe(true);
  expect(sameGrapes(["Merlot"], ["Malbec", "Merlot"])).toBe(false);
});
