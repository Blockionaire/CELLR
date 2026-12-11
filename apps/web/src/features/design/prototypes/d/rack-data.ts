import { RACKS, slotsOf, type ProtoWine, type RackSlot } from "../data";

/**
 * FICTIONAL racks for the Phase 1d rack directions. The names, sizes and what lies where are those of the prototype
 * cellar (`../data`); added here is what Smart Cellar knows about a real place and a picture of it has to respect:
 * what kind of furniture it is, what it is made of, and how a bottle lies in it.
 *
 * `lie` follows the 3D engine's own poses (features/cellar/storage3d/parts.ts): "z" is a bottle lying with its neck
 * towards you (a rack, a bin, a wine fridge), "x" is a bottle lying along the wall with its label towards you (pegs
 * and rails). Nothing here is read by Smart Cellar, and nothing of Smart Cellar is changed.
 */
export interface ProtoRack {
  name: (typeof RACKS)[number]["name"];
  rows: number;
  cols: number;
  kind: "rack" | "wall" | "fridge";
  material: "wood" | "metal" | "lacquer";
  lie: "z" | "x";
  door: "none" | "glass";
  lighting: "none" | "warm";
  /** What it is, in a few words under its name. */
  what: string;
}

/** How a bottle lies in a place, in the words a person would use. */
export const lieWords = (rack: Pick<ProtoRack, "lie">) =>
  rack.lie === "z" ? "hals naar voren" : "etiket naar voren";

const DETAILS: Record<ProtoRack["name"], Omit<ProtoRack, "name" | "rows" | "cols">> = {
  "Rek A": {
    kind: "rack",
    material: "wood",
    lie: "z",
    door: "none",
    lighting: "none",
    what: "Eiken vakkenrek",
  },
  "Rek B": {
    kind: "wall",
    material: "metal",
    lie: "x",
    door: "none",
    lighting: "none",
    what: "Stalen wandrek",
  },
  Wijnklimaatkast: {
    kind: "fridge",
    material: "lacquer",
    lie: "z",
    door: "glass",
    lighting: "warm",
    what: "Klimaatkast met glazen deur",
  },
};

export const PROTO_RACKS: readonly ProtoRack[] = RACKS.map((r) => ({ ...r, ...DETAILS[r.name] }));

export interface RackView {
  rack: ProtoRack;
  slots: RackSlot[];
  filled: number;
}

export const rackViews = (wines: readonly ProtoWine[]): RackView[] =>
  PROTO_RACKS.map((rack) => {
    const slots = slotsOf(rack, wines);
    return { rack, slots, filled: slots.filter((s) => s.wine).length };
  });

/** Where a wine's bottles lie in its rack, in words: "rij 2, plek 4 tot 6". */
export function placeWords(wine: ProtoWine, rack: ProtoRack): string {
  if (!wine.place) return "Zonder plek";
  const first = (wine.place.row - 1) * rack.cols + (wine.place.col - 1);
  const last = Math.min(first + wine.bottles, rack.rows * rack.cols) - 1;
  const rowOf = (i: number) => Math.floor(i / rack.cols) + 1;
  const colOf = (i: number) => (i % rack.cols) + 1;
  if (last <= first) return `rij ${rowOf(first)}, plek ${colOf(first)}`;
  return rowOf(first) === rowOf(last)
    ? `rij ${rowOf(first)}, plek ${colOf(first)} tot ${colOf(last)}`
    : `rij ${rowOf(first)}, plek ${colOf(first)} tot rij ${rowOf(last)}, plek ${colOf(last)}`;
}

/** The place of each of a wine's bottles, one by one, in the order they lie. */
export function bottlePlaces(
  wine: ProtoWine,
  rack: ProtoRack,
): Array<{ row: number; col: number }> {
  if (!wine.place) return [];
  const first = (wine.place.row - 1) * rack.cols + (wine.place.col - 1);
  const last = Math.min(first + wine.bottles, rack.rows * rack.cols) - 1;
  const places = [];
  for (let i = first; i <= last; i += 1)
    places.push({ row: Math.floor(i / rack.cols) + 1, col: (i % rack.cols) + 1 });
  return places;
}
