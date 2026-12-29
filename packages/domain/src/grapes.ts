import { normalizeText } from "./cellar";

/**
 * THE GRAPES CELLR KNOWS, and what a label or a person calls them.
 *
 * A wine's grapes are kept as rows of the reference table `public.grapes` (supabase/seed/001_grapes.sql), so only a
 * grape of that table can be saved. This is the same list on the device: a form says at once, also offline, under
 * which name a grape is saved ("Shiraz" is kept as Syrah) and which one it does not know. A test pins the names, the
 * colours and the database's own aliases to the seed.
 *
 * A grape we do not know is only that: unknown to us, never wrong. The list is not complete.
 */
export const RED_GRAPES = [
  "Agiorgitiko",
  "Aglianico",
  "Aragonez",
  "Baga",
  "Barbera",
  "Blaufränkisch",
  "Bobal",
  "Bonarda",
  "Cabernet Cortis",
  "Cabernet Franc",
  "Cabernet Sauvignon",
  "Canaiolo",
  "Carignan",
  "Carignano",
  "Cariñena",
  "Carménère",
  "Cinsault",
  "Colorino",
  "Corvina",
  "Dolcetto",
  "Frappato",
  "Gamay",
  "Garnacha",
  "Graciano",
  "Grenache",
  "Grolleau",
  "Kadarka",
  "Kékfrankos",
  "Lagrein",
  "Lemberger",
  "Malbec",
  "Mazuelo",
  "Mencía",
  "Merlot",
  "Molinara",
  "Monastrell",
  "Mondeuse",
  "Montepulciano",
  "Mourvèdre",
  "Nebbiolo",
  "Négrette",
  "Negroamaro",
  "Nerello Mascalese",
  "Nero d'Avola",
  "Nero di Troia",
  "Nielluccio",
  "País",
  "Petit Verdot",
  "Pinot Meunier",
  "Pinot Noir",
  "Pinotage",
  "Poulsard",
  "Primitivo",
  "Refosco",
  "Refošk",
  "Regent",
  "Rondinella",
  "Sagrantino",
  "Sangiovese",
  "Sankt Laurent",
  "Schiava",
  "Sciaccarello",
  "Syrah",
  "Tannat",
  "Tempranillo",
  "Tibouren",
  "Tinta Barroca",
  "Tinta Roriz",
  "Tinto Cão",
  "Touriga Franca",
  "Touriga Nacional",
  "Trincadeira",
  "Trollinger",
  "Trousseau",
  "Xinomavro",
  "Zinfandel",
  "Zweigelt",
] as const;

export const WHITE_GRAPES = [
  "Albariño",
  "Aligoté",
  "Altesse",
  "Alvarinho",
  "Arneis",
  "Assyrtiko",
  "Bacchus",
  "Carricante",
  "Catarratto",
  "Chardonnay",
  "Chasselas",
  "Chenin Blanc",
  "Clairette",
  "Cortese",
  "Elbling",
  "Falanghina",
  "Fiano",
  "Friulano",
  "Furmint",
  "Garganega",
  "Gewürztraminer",
  "Glera",
  "Godello",
  "Grauburgunder",
  "Grechetto",
  "Greco",
  "Grenache Blanc",
  "Grillo",
  "Gros Manseng",
  "Grüner Veltliner",
  "Hárslevelű",
  "Jacquère",
  "Johanniter",
  "Loureiro",
  "Macabeo",
  "Malagousia",
  "Malvasia",
  "Malvazija",
  "Marsanne",
  "Melon de Bourgogne",
  "Moscatel",
  "Moscato",
  "Moschofilero",
  "Müller-Thurgau",
  "Muscadelle",
  "Muscat",
  "Palomino",
  "Parellada",
  "Pecorino",
  "Pedro Ximénez",
  "Petit Manseng",
  "Petite Arvine",
  "Picpoul",
  "Pinot Bianco",
  "Pinot Blanc",
  "Pinot Grigio",
  "Pinot Gris",
  "Ribolla Gialla",
  "Riesling",
  "Roditis",
  "Roussanne",
  "Sauvignon Blanc",
  "Savagnin",
  "Semillon",
  "Sercial",
  "Silvaner",
  "Solaris",
  "Souvignier Gris",
  "Sylvaner",
  "Torrontés",
  "Trebbiano",
  "Treixadura",
  "Verdejo",
  "Verdelho",
  "Verdicchio",
  "Vermentino",
  "Vernaccia",
  "Viognier",
  "Viura",
  "Weissburgunder",
  "Welschriesling",
  "Xarel·lo",
  "Zibibbo",
] as const;

export type GrapeName = (typeof RED_GRAPES)[number] | (typeof WHITE_GRAPES)[number];

/** Other names the reference table itself keeps with a grape (the search finds a wine by them too). */
export const GRAPE_ALIASES: Partial<Record<GrapeName, readonly string[]>> = {
  Grenache: ["Cannonau"],
  "Pinot Noir": ["Spätburgunder"],
  "Ribolla Gialla": ["Rebula"],
  Syrah: ["Shiraz"],
  Tempranillo: ["Tinto Fino"],
  Vermentino: ["Rolle"],
};

/**
 * The same grape under a name the table does not have: another language, a colour added, an older spelling. Only names
 * that mean one grape and nothing else; a name that is several grapes ("Cabernet", "Malvasia Nera") stays unknown.
 */
const ALSO_CALLED: Partial<Record<GrapeName, readonly string[]>> = {
  Blaufränkisch: ["Blaufraenkisch"],
  Carignan: ["Carignane"],
  "Chenin Blanc": ["Chenin", "Steen"],
  Cinsault: ["Cinsaut"],
  Friulano: ["Tocai Friulano"],
  Garnacha: ["Garnacha Tinta"],
  Gewürztraminer: ["Gewuerztraminer", "Traminer Aromatico"],
  Grauburgunder: ["Grauer Burgunder", "Ruländer"],
  Grenache: ["Grenache Noir"],
  "Grenache Blanc": ["Garnacha Blanca", "Garnatxa Blanca"],
  "Grüner Veltliner": ["Gruener Veltliner"],
  Macabeo: ["Maccabeu", "Macabeu"],
  Malbec: ["Côt"],
  "Melon de Bourgogne": ["Melon"],
  Mourvèdre: ["Mataro"],
  "Müller-Thurgau": ["Mueller-Thurgau", "Rivaner"],
  Negroamaro: ["Negro Amaro"],
  Picpoul: ["Piquepoul", "Picpoul Blanc"],
  "Pinot Blanc": ["Pinot Blanco"],
  "Pinot Meunier": ["Meunier", "Schwarzriesling", "Müllerrebe"],
  "Pinot Noir": [
    "Pinot Nero",
    "Blauburgunder",
    "Spaetburgunder",
    "Blauer Burgunder",
    "Blauer Spätburgunder",
  ],
  Riesling: ["Rheinriesling"],
  Roditis: ["Rhoditis"],
  "Sankt Laurent": ["St. Laurent", "Saint Laurent"],
  "Sauvignon Blanc": ["Fumé Blanc", "Sauvignon"],
  Silvaner: ["Grüner Silvaner"],
  Trebbiano: ["Ugni Blanc"],
  Weissburgunder: ["Weisser Burgunder"],
  Welschriesling: ["Graševina", "Laški Rizling", "Riesling Italico"],
  "Xarel·lo": ["Xarello"],
  Zweigelt: ["Blauer Zweigelt"],
};

const NAMES: readonly GrapeName[] = [...RED_GRAPES, ...WHITE_GRAPES];
let index: ReadonlyMap<string, GrapeName> | null = null;
/** Built on first use: most screens never ask. */
const byName = () =>
  (index ??= new Map(
    // the table's own names last: they always mean themselves
    [
      ...NAMES.flatMap((name) => (ALSO_CALLED[name] ?? []).map((a) => [a, name] as const)),
      ...NAMES.flatMap((name) => (GRAPE_ALIASES[name] ?? []).map((a) => [a, name] as const)),
      ...NAMES.map((name) => [name, name] as const),
    ].map(([text, name]) => [normalizeText(text), name] as const),
  ));

/** How many grapes one wine keeps: more than any label lists. */
export const MAX_GRAPES = 20;
/** Said when an edit would leave more than that. */
export const TOO_MANY_GRAPES = "A wine keeps at most 20 grapes. Take one out first.";
/** How long one grape's name may be, as written. */
export const MAX_GRAPE_LENGTH = 80;

/** A grape's share ("Merlot 60%", "60 % Merlot") is not part of its name. */
const SHARE = /\(?\s*\d+(?:[.,]\d+)?\s*%\s*\)?/g;
const withoutShare = (text: string) => text.replace(SHARE, " ").replace(/\s+/g, " ").trim();

/** The name this grape is saved under, whatever language or spelling it is written in; null when we don't know it. */
export const grapeNamed = (text: string): GrapeName | null =>
  byName().get(normalizeText(withoutShare(text))) ?? null;

/** Also the name of a place ("Vino Nobile di Montepulciano"): a grape only where the label lists its grapes. */
export const ALSO_A_PLACE: ReadonlySet<string> = new Set(["montepulciano"]);

/** Other grapes, not in the list or more than one: never taken for a slip of the pen of the one they look like. */
const NO_SLIP: ReadonlySet<string> = new Set([
  "lairen",
  "pinela",
  "auxerrois",
  "humagne",
  "morrastel",
  "pelaverga",
  "albarin",
  "verdello",
  "pedro gimenez",
  "torrontel",
  "molinera",
]);

/** Letters added, left out, changed or swapped between two words, counted up to `most`; more is `most + 1`. */
function slips(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let n = Math.min(
        last[j]! + 1,
        row[j - 1]! + 1,
        last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        n = Math.min(n, before[j - 2]! + 1);
      row.push(n);
    }
    if (Math.min(...row) > most) return most + 1;
    [before, last] = [last, row];
  }
  return Math.min(last[b.length]!, most + 1);
}

/** Words that tell one grape from another of the same family ("Cabernet Blanc"): never a slip of the pen. */
const COLOURS =
  "blanc,blanche,noir,gris,rouge,rose,vert,bianco,bianca,nero,nera,grigio,rosso,rossa,rosa,blanco,blanca,negro,negra," +
  "tinto,tinta,roja,branco,branca,weiss,weisser,rot,roter,blau,blauer,grau,grauer,musque,dore,jaune,moscato,precoce";

let words: Set<string> | null = null;
const grapeWords = (): ReadonlySet<string> =>
  (words ??= new Set([
    ...COLOURS.split(","),
    ...[...byName().keys()].flatMap((n) => n.split(" ")),
  ]));

/** Whether `said` can be `name` written wrong: word for word, and no word that differs is a grape's word itself. */
function writtenWrong(said: string, name: string): boolean {
  const [ours, theirs] = [said.split(" "), name.split(" ")];
  if (ours.length !== theirs.length) return ours.join("") === theirs.join("");
  return ours.every((word, i) => word === theirs[i] || !grapeWords().has(word));
}

/**
 * The grape that was probably meant by a name we do not know ("Merlott"), or null: one letter off, two in a very long
 * name, with the same first letter, and only when one grape is nearest. Our list is not complete, so a name that may be
 * another grape is left alone. To offer, never to fill in.
 */
export function likelyGrape(written: string): GrapeName | null {
  const said = normalizeText(withoutShare(written));
  if (said.length < 5 || byName().has(said) || NO_SLIP.has(said)) return null;
  const most = said.length < 12 ? 1 : 2;
  let nearest = most + 1;
  let found = new Set<GrapeName>();
  for (const [name, grape] of byName()) {
    if (name[0] !== said[0] || name.length < 4) continue;
    const n = slips(said, name, most);
    if (n > most || !writtenWrong(said, name)) continue;
    if (n < nearest) [nearest, found] = [n, new Set()];
    if (n === nearest) found.add(grape);
  }
  return found.size === 1 ? [...found][0]! : null;
}

/** "Syrah, Grenache & Mourvèdre" → its grapes, as written. */
export function splitGrapes(text: string): string[] {
  // the shares first: the comma of "12,5%" separates nothing
  return text
    .replace(SHARE, " ")
    .split(/[,;/&+\n]|\s(?:and|und|en|et|y)\s/i)
    .map((g) => g.replace(/\s+/g, " ").trim())
    .filter((g) => /\p{L}/u.test(g));
}

export interface GrapeReading {
  /** The names to save, each once, in the order written. */
  names: GrapeName[];
  /** Written under a name that is really another one's ("Shiraz"), and what it is saved as. */
  renamed: Array<{ written: string; name: GrapeName }>;
  /** Not in our list: said, and not saved. */
  unknown: string[];
}

/** What the grapes as written mean: what is saved (the first `MAX_GRAPES`), under which name, and what we do not know. */
export function readGrapes(written: string | readonly string[]): GrapeReading {
  const reading = readAll(written);
  return { ...reading, names: reading.names.slice(0, MAX_GRAPES) };
}

/** The same, with every grape in it: an edit must see one too many, never take it for one taken out. */
function readAll(written: string | readonly string[]): GrapeReading {
  const reading: GrapeReading = { names: [], renamed: [], unknown: [] };
  for (const text of typeof written === "string" ? splitGrapes(written) : written) {
    const name = grapeNamed(text);
    if (!name) {
      if (withoutShare(text) && !reading.unknown.includes(text)) reading.unknown.push(text);
      continue;
    }
    // accents and capitals are the same name; another word is worth saying
    if (
      normalizeText(withoutShare(text)) !== normalizeText(name) &&
      !reading.renamed.some((r) => r.name === name)
    )
      reading.renamed.push({ written: withoutShare(text), name });
    if (!reading.names.includes(name)) reading.names.push(name);
  }
  return reading;
}

/** The grapes part of a new wine as it is sent: the names we know, or nothing at all when there are none. */
export function grapesInput(text: string | undefined): { grapes?: string[] } {
  const { names } = readGrapes(text ?? "");
  return names.length > 0 ? { grapes: names } : {};
}

/**
 * One grape in the form `public.grapes.normalized_name` holds it, whatever accents, capitals or other name it is
 * written with. A name we do not know keeps its own: the database may know a grape this version does not yet.
 */
export const grapeKey = (text: string): string =>
  normalizeText(grapeNamed(text) ?? withoutShare(text));

/**
 * What a form says under the grapes field: which ones are saved under another name, and which are not saved at all.
 * While the person is still `typing`, the last word is not finished: nothing is said about not knowing it yet. The
 * wine's own grapes (`kept`) are saved already, also one this version does not know.
 */
export function grapeNotes(
  text: string,
  typing: boolean,
  kept: readonly string[] = [],
): Pick<GrapeReading, "renamed" | "unknown"> {
  const { renamed, unknown } = readGrapes(text);
  const last = typing ? splitGrapes(text).at(-1) : undefined;
  const own = new Set(kept.map(grapeKey));
  return { renamed, unknown: unknown.filter((g) => g !== last && !own.has(grapeKey(g))) };
}

/** One grape that the table keeps under more than one of its own names: the name follows the country it grows in. */
const ONE_GRAPE: ReadonlyArray<readonly GrapeName[]> = [
  ["Albariño", "Alvarinho"],
  ["Blaufränkisch", "Kékfrankos", "Lemberger"],
  ["Carignan", "Carignano", "Cariñena", "Mazuelo"],
  ["Garnacha", "Grenache"],
  ["Macabeo", "Viura"],
  ["Monastrell", "Mourvèdre"],
  ["Moscatel", "Moscato", "Muscat"],
  ["Nielluccio", "Sangiovese"],
  ["Pinot Bianco", "Pinot Blanc", "Weissburgunder"],
  ["Pinot Grigio", "Pinot Gris", "Grauburgunder"],
  ["Primitivo", "Zinfandel"],
  ["Refosco", "Refošk"],
  ["Schiava", "Trollinger"],
  ["Silvaner", "Sylvaner"],
  ["Aragonez", "Tempranillo", "Tinta Roriz"],
];

/** The same grape, also where one name is another country's ("Garnacha" and "Grenache"). */
export const sameVariety = (a: GrapeName, b: GrapeName): boolean =>
  a === b || ONE_GRAPE.some((names) => names.includes(a) && names.includes(b));

export interface GrapesEdit {
  /** What goes in the patch; null when the person changed nothing. */
  patch: { grapes?: string[]; grapesRemoved?: string[] } | null;
  /** Taken out of the text, and kept all the same: another grape in it is one we do not know (yet). */
  held: string[];
}

/**
 * What an edit of a wine's grapes means: `kept` is what the wine had when the form opened, `text` what the field
 * says now. `grapes` is the whole list, as a server from before `grapesRemoved` takes it; what goes is named apart,
 * so that a grape this version cannot read is never taken for one the person took out. Nothing is taken out while the
 * text holds a grape we do not know: put in the place of another, it would leave the wine with neither.
 *
 * More than `MAX_GRAPES` with one added: the whole list goes in the patch, and `UpdateWineSchema` refuses it with
 * `TOO_MANY_GRAPES`; nothing is cut off. A wine can have more already (two people adding at once): then one can still
 * be taken out, and only that is sent.
 */
export function grapesEdit(kept: readonly string[], text: string): GrapesEdit {
  if (text.trim() === kept.join(", ")) return { patch: null, held: [] }; // not touched
  const { names, unknown } = readAll(text);
  const own = new Set(kept.map(grapeKey));
  const written = new Set([...names, ...unknown].map(grapeKey));
  const gone = kept.filter((g) => !written.has(grapeKey(g)));
  const added = names.filter((g) => !own.has(grapeKey(g)));
  const held = unknown.some((g) => !own.has(grapeKey(g))) ? gone : [];
  const removed = held.length > 0 ? [] : gone;
  if (added.length === 0 && removed.length === 0) return { patch: null, held };
  const grapes = [...kept.filter((g) => !removed.includes(g)), ...added];
  return {
    patch: {
      ...(added.length > 0 || grapes.length <= MAX_GRAPES ? { grapes } : {}),
      ...(removed.length > 0 ? { grapesRemoved: removed } : {}),
    },
    held,
  };
}
