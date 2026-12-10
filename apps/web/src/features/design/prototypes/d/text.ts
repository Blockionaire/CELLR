/**
 * A house's name without the word every house has in front of it: "Domaine de la Goudhoek" becomes "Goudhoek". Only
 * a lower-case particle is dropped, so a name that starts with a capital ("De Lange Akker") stays whole.
 */
export const shortHouse = (producer: string) =>
  producer
    .replace(
      /^(ch[âa]teau|domaine|weingut|bodegas?|castello|champagne|wijngoed|tenuta|quinta|mas|viña|cantina)\s+/i,
      "",
    )
    .replace(/^(?:de la\s+|de l[’']\s*|des\s+|du\s+|del\s+|di\s+|do\s+|de\s+|d[’']\s*)/, "");
