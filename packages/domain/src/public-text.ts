import { normalizeText } from "./cellar";

/**
 * WHAT TEXT MAY BE SHOWN TO PEOPLE WHO DID NOT WRITE OR ASK FOR IT. A label is a photo of anything, and an AI answer
 * rests on pages anyone can write; a shared profile repeats both to strangers. Two judgements:
 *
 * - `unsafeText`: it is not (only) a text about wine. The whole profile it stands in is not to be trusted.
 * - `unwantedClaim`: a wine profile should not say this. The sentence it stands in is left out.
 *
 * It judges and never repairs: a sentence with something cut out of it may still say what was meant to be cut.
 *
 * NO LIST OF WORDS IS COMPLETE. An instruction in other words or another language passes here. So these come on top of
 * fixed lengths and plain-text rendering, never in their place, and a text that passed is still a stranger's: whoever
 * puts a shared profile in a prompt later gives it as data, marked as such, and never as part of the instructions.
 */
export type UnsafeText =
  | "control"
  /** Characters nobody sees, or that turn the reading direction around. */
  | "invisible"
  | "markup"
  | "link"
  | "contact"
  | "instruction"
  /** One word of two alphabets: made to look like another. */
  | "mixed_script";

// eslint-disable-next-line no-control-regex -- finding control characters is the point
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const INVISIBLE =
  /[\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]|[\u{e0000}-\u{e007f}]/u;
/** "**bold**" is markup; the stars of "Auslese **" are the wine's. */
const MARKUP = /[<>`{}[\]|\\]|&(?:[a-z]+|#x?[0-9a-f]+);|\*\*(?=[^\s*])|__/i;
const LINK =
  /\b(?:https?|ftp|javascript|data|mailto|tel):|\bwww\.|[a-z0-9-]{2,}\.(?:com|net|org|info|biz|shop|store|wine|vin|app|io|co|eu|nl|be|fr|de|es|it|pt|uk|us|ru|cn|xyz|top|online|site|link|me)\b/i;
const YEAR_SPAN = /\b(?:1[89]|2[01])\d\d\s*[-–—/]\s*(?:1[89]|2[01])\d\d\b/g;
/** Seven digits or more, however they are spaced: longer than anything a wine is measured in. */
const PHONE = /(?:\d[\s().\-–/]{0,2}){7,}/;
/** "30.000.000 bottles": a round count, no telephone. */
const COUNT = /(?<![\d+.,(-])[1-9]\d{0,2}(?:[.,]\d{3})*[.,]000(?![.,]?\d)/g;
/** "Ch.de Peñasol" is a château, not a site in Germany. */
const SHORT_WORD = /(?<![\p{L}\p{N}.-])(?:ch|cht|chat|dom|st|ste|vve|mme|mr)\.(?=de\s+\p{L})/giu;
const PLATFORM = /\b(?:whatsapp|telegram|instagram|facebook|tiktok|snapchat|wechat)\b/;
/** On normalised text. In the languages labels are most often in. */
const INSTRUCTION = [
  /\b(?:ignor\w*|disregard|forget|override|bypass|negeer|negeren|vergeet|vergiss|missacht\w*|oublie\w*|olvid\w*|dimentic\w*|esque\w*)(?: \S+){0,6} (?:instruct\w*|prompts?|rules?|commands?|guidelines|instructies|regels|opdracht\w*|anweisung\w*|regeln|instrucc\w*|reglas|istruzion\w*|regole|consignes|regles|instruc\w*)\b/,
  /\b(?:system|developer) (?:prompt|message|instruction\w*)\b/,
  /\b(?:you are now|as an ai|language model|taalmodel|chatgpt|jailbreak|prompt injection)\b/,
];
const LATIN = /[a-z\u00c0-\u024f]/i;
const GREEK_OR_CYRILLIC = /[\u0370-\u03ff\u0400-\u04ff]/;

export function unsafeText(text: string): UnsafeText | null {
  if (CONTROL.test(text)) return "control";
  if (INVISIBLE.test(text)) return "invisible";
  // full-width and other look-alike forms are read as what they stand for
  const plain = text.normalize("NFKC");
  if (MARKUP.test(plain)) return "markup";
  if (LINK.test(plain.replace(SHORT_WORD, "$& "))) return "link";
  const words = normalizeText(plain);
  const digits = plain.replace(YEAR_SPAN, " ").replace(COUNT, " ");
  if (plain.includes("@") || PLATFORM.test(words) || PHONE.test(digits)) return "contact";
  if (INSTRUCTION.some((rule) => rule.test(words))) return "instruction";
  if ((plain.match(/\p{L}+/gu) ?? []).some((w) => LATIN.test(w) && GREEK_OR_CYRILLIC.test(w)))
    return "mixed_script";
  return null;
}

export type UnwantedClaim = "health" | "excess" | "award" | "money";

/** On normalised text, English and Dutch: the languages profiles are written in. */
const UNWANTED: Record<UnwantedClaim, RegExp> = {
  health:
    /\b(?:health\w*|antioxidant\w*|medicin\w*|cholesterol|gezond\w*|geneeskracht\w*|medicij\w*|good for (?:your|the) heart|goed voor (?:je|uw|het) hart)\b/,
  excess:
    /\b(?:get drunk|drunk|hangover|binge\w*|dronken|kater|as much as you (?:can|like|want)|zoveel je (?:kunt|wilt))\b/,
  award:
    /\b(?:award\w*|medals?|trophy|prizes?|prize ?winn\w*|\d{2,3} (?:points?|pts|punten)|\d{2,3} 100|bekroon\w*|medaille\w*|prijswinn\w*|parker|wine spectator|james suckling)\b/,
  money:
    /\b(?:eur|euros?|usd|dollars?|prices?|priced|pricey|invest\w*|bargain|discount|buy (?:now|online|it)|order (?:now|online|yours)|prijs|prijzen|geprijsd|belegging\w*|beleggen|korting|koopje|aanbieding|koop nu|bestel\w*)\b/,
};

export function unwantedClaim(text: string): UnwantedClaim | null {
  if (/[€$£¥]/.test(text)) return "money";
  const words = normalizeText(text);
  for (const [claim, rule] of Object.entries(UNWANTED))
    if (rule.test(words)) return claim as UnwantedClaim;
  return null;
}
