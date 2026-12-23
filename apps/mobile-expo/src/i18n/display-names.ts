import { REGION_NAMES } from "./region-names.generated";

/**
 * COUNTRY NAMES ON HERMES. The domain names a country with `Intl.DisplayNames` (`countryName`, packages/domain
 * countries.ts), which Hermes does not have: every country then showed as its code ("FR"). This installs a small
 * `Intl.DisplayNames` for regions only, in English and Dutch, from a generated table of ICU's own names
 * (region-names.generated.ts, about 12 KB of source), and only where the engine has none that names a region. So
 * the domain's code, the web's and every screen of the app say "France" / "Frankrijk", with no package added.
 *
 * Any other kind of name (`language`, `currency`, …) is refused with a RangeError, as an engine refuses a type it
 * does not know; `countryName` then falls back to the code, as it always did.
 */

type Language = keyof typeof REGION_NAMES;

const languageOf = (locales: string | readonly string[] | undefined): Language => {
  const list = typeof locales === "string" ? [locales] : (locales ?? []);
  for (const tag of list) {
    const language = tag.split(/[-_]/)[0]?.toLowerCase();
    if (language === "en" || language === "nl") return language;
  }
  return "en";
};

export interface RegionNamesOptions {
  type: string;
  fallback?: "code" | "none";
}

/** `Intl.DisplayNames` as far as the app needs it: `new DisplayNames(["nl"], { type: "region" }).of("FR")`. */
export class RegionDisplayNames {
  private readonly language: Language;
  private readonly fallback: "code" | "none";

  constructor(locales: string | readonly string[] | undefined, options: RegionNamesOptions) {
    if (options?.type !== "region")
      throw new RangeError(`Only region names are available here, not "${String(options?.type)}"`);
    this.language = languageOf(locales);
    this.fallback = options.fallback ?? "code";
  }

  of(code: string): string | undefined {
    if (!/^[A-Za-z]{2}$|^\d{3}$/.test(code)) throw new RangeError(`Invalid region code: ${code}`);
    const name = REGION_NAMES[this.language][code.toUpperCase()];
    return name ?? (this.fallback === "code" ? code.toUpperCase() : undefined);
  }

  resolvedOptions() {
    return { locale: this.language, type: "region", style: "long", fallback: this.fallback };
  }
}

/** Whether this engine names a region in Dutch already (V8 and JavaScriptCore do, Hermes does not). */
export function namesRegions(intl: typeof Intl = Intl): boolean {
  try {
    const display = (intl as { DisplayNames?: typeof Intl.DisplayNames }).DisplayNames;
    if (typeof display !== "function") return false;
    return new display(["nl"], { type: "region" }).of("FR") === "Frankrijk";
  } catch {
    return false;
  }
}

/** Installs RegionDisplayNames as `Intl.DisplayNames` when the engine cannot name regions itself. */
export function installRegionNames(intl: typeof Intl = Intl): boolean {
  if (namesRegions(intl)) return false;
  Object.defineProperty(intl, "DisplayNames", {
    value: RegionDisplayNames,
    configurable: true,
    writable: true,
  });
  return true;
}
