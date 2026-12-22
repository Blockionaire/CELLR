import addEn from "./messages/mobile/add.en.json";
import addNl from "./messages/mobile/add.nl.json";
import cellarEn from "./messages/mobile/cellar.en.json";
import cellarNl from "./messages/mobile/cellar.nl.json";
import consentEn from "./messages/mobile/consent.en.json";
import consentNl from "./messages/mobile/consent.nl.json";
import homeEn from "./messages/mobile/home.en.json";
import homeNl from "./messages/mobile/home.nl.json";
import onboardingEn from "./messages/mobile/onboarding.en.json";
import onboardingNl from "./messages/mobile/onboarding.nl.json";
import placesEn from "./messages/mobile/places.en.json";
import placesNl from "./messages/mobile/places.nl.json";
import profileEn from "./messages/mobile/profile.en.json";
import profileNl from "./messages/mobile/profile.nl.json";
import securityEn from "./messages/mobile/security.en.json";
import securityNl from "./messages/mobile/security.nl.json";
import shellEn from "./messages/mobile/shell.en.json";
import shellNl from "./messages/mobile/shell.nl.json";
import webEn from "./messages/web.en.json";
import webNl from "./messages/web.nl.json";
import type { Locale } from "./locale";

/**
 * Every message the app shows, per language: the web's namespaces as `pnpm mobile:messages` copied them
 * (messages/web.*.json, never edited by hand), and under `mobile` the words only the app needs, one file per area
 * and language (messages/mobile/<area>.<locale>.json). Each area belongs to one work package
 * (docs/mobile/NATIVE-APP-PLAN.md §3), so packages never edit the same file:
 *
 *   shell       the shell itself (WP0)          cellar    Cellar, wine detail, history (WP4)
 *   add         Scan and add by hand (WP5)      places    Places and the place picker (WP6)
 *   home        Home (WP7)                      onboarding  Onboarding (WP7)
 *   profile     Profile and account (WP8)       security  PIN sign-in and security (WP1)
 *   consent     AI consent (WP3)
 *
 * Both languages of an area hold the same keys (catalog.test.ts).
 */
const en = {
  ...webEn,
  mobile: {
    shell: shellEn,
    home: homeEn,
    onboarding: onboardingEn,
    cellar: cellarEn,
    add: addEn,
    places: placesEn,
    profile: profileEn,
    security: securityEn,
    consent: consentEn,
  },
};

export type Messages = typeof en;

const nl: Messages = {
  ...webNl,
  mobile: {
    shell: shellNl,
    home: homeNl,
    onboarding: onboardingNl,
    cellar: cellarNl,
    add: addNl,
    places: placesNl,
    profile: profileNl,
    security: securityNl,
    consent: consentNl,
  },
};

export const catalog: Record<Locale, Messages> = { en, nl };

/** The areas under `mobile`, for the tests. */
export const AREAS = Object.keys(en.mobile) as (keyof Messages["mobile"])[];
