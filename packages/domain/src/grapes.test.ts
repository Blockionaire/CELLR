import { describe, expect, it } from "vitest";
// First, as in the index: the two files import each other.
import { UpdateWineSchema } from "./cellar";
import {
  GRAPE_ALIASES,
  grapeNamed,
  grapeNotes,
  grapesEdit,
  MAX_GRAPES,
  readGrapes,
  RED_GRAPES,
  splitGrapes,
  TOO_MANY_GRAPES,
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

it.each([
  "Lairen", // Malvar, and Airén in the south of Spain
  "Humagne", // Blanche and Rouge
  "Pinela", // of Slovenia; Pinella is of the Euganean hills
  "Morrastel", // Graciano, and Monastrell
  "Cabernet Gernischt", // Carménère, and Cabernet Franc
  "Maturana Tinta", // Trousseau, and a grape of its own in Rioja
  "Auxerrois", // Auxerrois Blanc, and Malbec in Cahors
  "Petite Syrah", // Durif, and Syrah with small berries
  "Pelaverga", // the one of Verduno (Piccolo), and the one of Saluzzo
])("%s means more than one grape, so it is not taken for either", (written) => {
  expect(grapeNamed(written)).toBeNull();
  expect(readGrapes([written])).toEqual({ names: [], renamed: [], unknown: [written] });
});

it.each([
  ["Malvasia Preta", "Moreto"],
  ["Refosco dal Peduncolo Rosso", "Refosco"],
  ["Pinella", "Pinot Blanc"],
])("%s is a grape of its own, not %s", (written, other) => {
  expect(grapeNamed(written)).toBe(written);
  expect(grapeNamed(other)).toBe(other);
});

it("keeps every full name of Muscat Blanc à Petits Grains as one grape, and the short names as they are", () => {
  const written = [
    "Muscat Blanc à Petits Grains",
    "Moscato Bianco",
    "Moscato Canelli",
    "Moscatel de Grano Menudo",
  ];
  expect(readGrapes(written).names).toEqual(["Muscat"]);
  for (const name of ["Moscato", "Moscatel", "Moscato Giallo", "Muscat Ottonel"])
    expect(grapeNamed(name)).toBe(name);
  expect(grapeNamed("Muscat of Alexandria")).toBe("Zibibbo");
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
