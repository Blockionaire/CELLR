/**
 * Plural rules for ICU messages ("{count, plural, one {# bottle} other {# bottles}}"). Hermes may not have
 * Intl.PluralRules: the polyfill installs itself only when the engine lacks it (or lacks English), with Dutch and
 * English data. Imported once, first, by the root layout. Whether Hermes on SDK 58 needs it is unverified on a
 * device; with it, plurals work either way.
 */
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import "@formatjs/intl-pluralrules/locale-data/nl.js";
// Country names ("France", "Frankrijk"): Hermes has no Intl.DisplayNames (i18n/display-names.ts).
import { installRegionNames } from "./display-names";

installRegionNames();
