import { normalizeText } from "./cellar";
import { grapeNamed, splitGrapes } from "./grapes";
import { knownPlace } from "./wine-places";

/**
 * A PRODUCER THAT IS NO PRODUCER'S NAME. A label with one big word ("GEWURZTRAMINER") is easily read as if that were
 * who made it, and then nothing can be found or priced under it. A name that is exactly a grape, a place or a kind of
 * wine is therefore asked about: "this is a grape, who made the wine?". Exactly, and nothing else: "Château Margaux",
 * "Domaine de Chablis" and "Riesling & Co" are left alone. It is a question and never a refusal, because somebody may
 * really be called so.
 */
export type NotAMaker = "grape" | "place" | "type";

/** Kinds of wine and what stands on a label beside them, as `normalizeText` writes them. */
const KINDS: ReadonlySet<string> = new Set(
  (
    "red wine,white wine,rose wine,rose,sparkling wine,dessert wine,orange wine,fortified wine,table wine,wine," +
    "vin rouge,vin blanc,vin rose,vin mousseux,vin de table,vin de france,vin,rouge,blanc,cremant," +
    "vino rosso,vino bianco,vino rosato,vino spumante,vino da tavola,vino,rosso,bianco,rosato,spumante,frizzante," +
    "vino tinto,vino blanco,vino rosado,vino de mesa,tinto,blanco,rosado,cava,vinho tinto,vinho branco,vinho verde,vinho," +
    "rotwein,weisswein,rosewein,perlwein,schaumwein,sekt,wein," +
    "rode wijn,witte wijn,rose wijn,mousserende wijn,wijn," +
    "brut,extra brut,brut nature,demi sec,sec,dry,trocken,halbtrocken,kabinett,spatlese,auslese," +
    "reserva,gran reserva,crianza,riserva,reserve,grand cru,premier cru,grand vin,cuvee,nv"
  ).split(","),
);

/** Names that are a place and a maker too: vineyards with one owner who is called after them, and La Rioja Alta. */
const BOTH: ReadonlySet<string> = new Set([
  "chateau grillet",
  "clos de tart",
  "clos des lambrays",
  "coulee de serrant",
  "romanee conti",
  "rioja alta",
  "la rioja alta",
]);

/** What this name is instead of a maker's; null when it may well be one, and for no name at all. */
export function notAMaker(producer: string | null | undefined): NotAMaker | null {
  const text = (producer ?? "").trim();
  const said = normalizeText(text);
  if (said === "" || BOTH.has(said)) return null;
  const grapes = splitGrapes(text);
  if (grapes.length > 0 && grapes.every((g) => grapeNamed(g) !== null)) return "grape";
  if (KINDS.has(said)) return "type";
  const place = knownPlace(text);
  // a place we know, whole: never a name with a place in it. ("Orange" is a word first: it names no place by itself.)
  return place && place.countries.length > 0 ? "place" : null;
}
