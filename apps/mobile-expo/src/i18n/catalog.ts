import addEn from "./messages/mobile/add.en.json";
import addNl from "./messages/mobile/add.nl.json";
import batchEn from "./messages/mobile/batch.en.json";
import batchNl from "./messages/mobile/batch.nl.json";
import cellarEn from "./messages/mobile/cellar.en.json";
import cellarNl from "./messages/mobile/cellar.nl.json";
import consentEn from "./messages/mobile/consent.en.json";
import consentNl from "./messages/mobile/consent.nl.json";
import dinnerEn from "./messages/mobile/dinner.en.json";
import dinnerNl from "./messages/mobile/dinner.nl.json";
import friendsEn from "./messages/mobile/friends.en.json";
import friendsNl from "./messages/mobile/friends.nl.json";
import homeEn from "./messages/mobile/home.en.json";
import homeNl from "./messages/mobile/home.nl.json";
import importEn from "./messages/mobile/import.en.json";
import importNl from "./messages/mobile/import.nl.json";
import introEn from "./messages/mobile/intro.en.json";
import introNl from "./messages/mobile/intro.nl.json";
import mineEn from "./messages/mobile/mine.en.json";
import mineNl from "./messages/mobile/mine.nl.json";
import momentsEn from "./messages/mobile/moments.en.json";
import momentsNl from "./messages/mobile/moments.nl.json";
import onboardingEn from "./messages/mobile/onboarding.en.json";
import onboardingNl from "./messages/mobile/onboarding.nl.json";
import placesEn from "./messages/mobile/places.en.json";
import placesNl from "./messages/mobile/places.nl.json";
import profileEn from "./messages/mobile/profile.en.json";
import profileNl from "./messages/mobile/profile.nl.json";
import reportEn from "./messages/mobile/report.en.json";
import reportNl from "./messages/mobile/report.nl.json";
import securityEn from "./messages/mobile/security.en.json";
import securityNl from "./messages/mobile/security.nl.json";
import shellEn from "./messages/mobile/shell.en.json";
import shellNl from "./messages/mobile/shell.nl.json";
import webEn from "./messages/web.en.json";
import webNl from "./messages/web.nl.json";
import { APP_NAME } from "../config/app-name";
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
 *   consent     AI consent (WP3)                mine      Wishlist, my ratings, taste profile, Insights
 *   friends     Friends, sharing, recommendations
 *   report      Reporting someone else's content (any screen)
 *   batch       Scanning several bottles in a row
 *   dinner      What to drink with dinner, from your own cellar
 *   import      Bringing the old Wijnkelder app's cellar over
 *   intro       The introduction before the first sign-in
 *   moments     The big 3D moments: opening a bottle (docs/mobile/OPEN-MOMENT.md)
 *
 * Both languages of an area hold the same keys (catalog.test.ts). The app's own files write its name as "{app}",
 * which is APP_NAME here, before any message is read.
 */
function withAppName<T>(tree: T): T {
  if (typeof tree === "string") return tree.replaceAll("{app}", APP_NAME) as T;
  if (tree === null || typeof tree !== "object") return tree;
  return Object.fromEntries(
    Object.entries(tree).map(([key, value]) => [key, withAppName(value)]),
  ) as T;
}

const en = {
  ...webEn,
  mobile: withAppName({
    shell: shellEn,
    friends: friendsEn,
    home: homeEn,
    import: importEn,
    intro: introEn,
    onboarding: onboardingEn,
    cellar: cellarEn,
    add: addEn,
    batch: batchEn,
    dinner: dinnerEn,
    places: placesEn,
    profile: profileEn,
    security: securityEn,
    consent: consentEn,
    report: reportEn,
    mine: mineEn,
    moments: momentsEn,
  }),
};

export type Messages = typeof en;

const nl: Messages = {
  ...webNl,
  mobile: withAppName({
    shell: shellNl,
    friends: friendsNl,
    home: homeNl,
    import: importNl,
    intro: introNl,
    onboarding: onboardingNl,
    cellar: cellarNl,
    add: addNl,
    batch: batchNl,
    dinner: dinnerNl,
    places: placesNl,
    profile: profileNl,
    security: securityNl,
    consent: consentNl,
    report: reportNl,
    mine: mineNl,
    moments: momentsNl,
  }),
};

export const catalog: Record<Locale, Messages> = { en, nl };

/** The areas under `mobile`, for the tests. */
export const AREAS = Object.keys(en.mobile) as (keyof Messages["mobile"])[];
