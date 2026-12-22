/** "FR" → "France", in the viewer's language. Falls back to the code if the runtime can't name it. */
export function countryName(code: string | null, locale: string): string | null {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** "Bordeaux, France" — region first, country as context. */
export function placeLine(region: string | null, countryCode: string | null, locale: string) {
  return [region, countryName(countryCode, locale)].filter(Boolean).join(", ");
}
