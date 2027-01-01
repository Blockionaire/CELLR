import type { AbstractIntlMessages } from "next-intl";

/**
 * Which translations go to the browser.
 *
 * A page is rendered on the server with the whole catalogue at hand, but a client component translates in the
 * browser, so its sentences have to travel with the page. Until Redesign 2.0 (P3 of the performance register) the
 * whole catalogue travelled in every document: 69 namespaces, about 150 KB, most of it for screens the visitor was
 * not on. Now they travel in three layers, each adding to the one above it:
 *
 *  1. `FRAME_MESSAGES`, in the root layout: what stands around every page, signed in or not. The navigation, the
 *     loading states, the error and not-found pages, the offline notice.
 *  2. `SHARED_MESSAGES`, in the layout of the signed-in app: what Home and the page of a wine use. Every visit
 *     passes through those two, and the wine card, the sheets and the error sentences they use come back on most
 *     other pages. A layout is sent once and stays while the visitor moves about, so opening a wine costs no
 *     translations at all but those of the sheet that merges two wines, which few people ever open: its page names
 *     them.
 *  3. what a page names itself, in `<ClientMessages namespaces={[…]}>` around its content: only what its own client
 *     components use beyond the two layers above. This travels with the page, every time it is fetched.
 *
 * An entry is a namespace ("scan") or one path inside a namespace ("ratings.title"). Name the namespace, unless
 * that sends more than `SPARE_LIMIT` bytes the page never reads: then name the paths.
 *
 * A new feature:
 *
 *  - gives its sentences a namespace of their own, and names it in the `<ClientMessages>` of the pages that show it,
 *    not here;
 *  - when Home or the page of a wine shows a small part of it (a banner, a button, a toast), names only those paths in
 *    `SHARED_MESSAGES`, as "friends" and "addBottle" do, and the whole namespace on its own pages;
 *  - when it is a sheet on the page of a wine, however rarely opened, names the paths it reads in `SHARED_MESSAGES`
 *    too: that page names nothing itself, and the test holds it to that;
 *  - writes its keys out: `t("saved")`. A key that is chosen or filled in, `t(a ? "b" : "c")` or a template, takes the
 *    whole namespace of its translator along, because the test cannot tell which sentences it reads: give those
 *    sentences a part of their own, `useTranslations("addBottle.fieldCheck")`. `t("status." + x)` takes only "status"
 *    of its translator's namespace, but the whole namespace when the translator is the root one.
 *
 * What each page needs: `SHOW_NEEDS=1 vitest run src/i18n/client-messages.test.ts --silent=false`.
 *
 * `client-messages.test.ts` reads the code and holds all of this: it fails when a client component uses a
 * translation that no layer above it hands over, when a layer hands over what nothing under it uses, when the same
 * entry is handed over twice, and when the shared layer outgrows `SHARED_BUDGET`.
 */
export const FRAME_MESSAGES: readonly string[] = [
  // buttons and sheets everywhere, the navigation, the pages for an error and for nothing found, the offline notice
  "common",
  "nav",
  "errorPage",
  "notFound",
  "offline",
  // the heading a loading state shows before its page arrives: one or two sentences of that page's namespace
  "cellar.title",
  "friends.title",
  "friends.subtitle",
  "history.back",
  "history.title",
  "history.subtitle",
  "profile.title",
  "sommelier.title",
  "sommelier.subtitle",
  "wishlist.title",
  "wishlist.subtitle",
];

/** What the client components of Home (`app/(app)/page.tsx`) and of a wine (`cellar/[vintageId]/page.tsx`) use. */
export const SHARED_MESSAGES: readonly string[] = [
  // the fields that correcting a wine shares with adding one; the rest travels with the pages that add a wine
  "addBottle.countryLabel",
  "addBottle.countryNone",
  "addBottle.fieldCheck",
  "addBottle.grapesHeld",
  "addBottle.grapesHint",
  "addBottle.grapesLabel",
  "addBottle.grapesLook",
  "addBottle.producerLabel",
  "addBottle.grapesSavedAs",
  "addBottle.grapesUnknown",
  "addBottle.nameLabel",
  "addBottle.placeCheck",
  "addBottle.priceError",
  "addBottle.regionLabel",
  // the card asking consent for wine information (a profile and a value on the page of a wine; also scanning and the
  // Koopcheck): only its own purpose's text, the Sommelier's and the profile's travel with their pages
  "aiConsent.allow",
  "aiConsent.allowedNow",
  "aiConsent.decline",
  "aiConsent.details",
  "aiConsent.offNote",
  "aiConsent.saved",
  "aiConsent.statusOutdated",
  "aiConsent.wine",
  "bottleExtras",
  "bottlePhoto",
  "bulk",
  "cellar",
  "drink",
  "drinkDetail",
  "editWine",
  "errors",
  "favorite",
  "framer",
  // the friends' banner of Home, recommending a wine, and the toasts of features/friends/hooks.ts; the rest travels
  // with the friends' pages
  "friends.accept",
  "friends.activityCount",
  "friends.activityInvite",
  "friends.activityRecommendation",
  "friends.activityTitle",
  "friends.decline",
  "friends.declined",
  "friends.entryBody",
  "friends.entryRecommendations",
  "friends.entryRequests",
  "friends.entryTitle",
  "friends.handleSaved",
  "friends.manageFriends",
  "friends.nowFriends",
  "friends.recommend",
  "friends.recommendBody",
  "friends.recommendNote",
  "friends.recommendNotePlaceholder",
  "friends.recommendPick",
  "friends.recommendSend",
  "friends.recommendTitle",
  "friends.recommendTo",
  "friends.recommended",
  "friends.requestSent",
  "friends.savedToWishlist",
  "friends.someone",
  "home",
  "insights",
  "moveBottle",
  "newPlace",
  "openBottle",
  "photo",
  // the four labels of a wine's facts in its sources (features/sources); the Koopcheck's own texts travel with the
  // pages that show it
  "purchaseCheck.appellation",
  "purchaseCheck.country",
  "purchaseCheck.region",
  "purchaseCheck.type",
  "rack",
  "racks.cellSwap",
  "ratingsPanel",
  "report",
  "sources",
  "storageKinds",
  "tasting",
  "valueDetail",
  "vintage",
  "wineTypes",
];

/**
 * The frame and the shared layer together, as JSON in the larger language, may weigh this much: they are in the
 * first document of every signed-in visit. Raising it is a decision about every page's first paint; the other way
 * out is to let the page that needs more hand it over itself.
 */
export const SHARED_BUDGET = 64_000;

/** A whole namespace may bring this many bytes its reader never uses, before the paths have to be named instead. */
export const SPARE_LIMIT = 2048;

type Messages = AbstractIntlMessages;

/** The parts of the catalogue named by `entries`: whole namespaces as they are, single paths as a part of theirs. */
export function pickMessages(all: Messages, entries: readonly string[]): Messages {
  const out: Messages = {};
  // whole namespaces first: a path inside one of them adds nothing, and the namespace keeps its identity (a value
  // sent twice in one page is written once)
  for (const entry of entries) if (!entry.includes(".") && entry in all) out[entry] = all[entry]!;
  for (const entry of entries) {
    if (!entry.includes(".")) continue;
    const path = entry.split(".");
    const value = path.reduce<unknown>(
      (at, part) =>
        at && typeof at === "object" ? (at as Record<string, unknown>)[part] : undefined,
      all,
    );
    if (value === undefined) continue;
    let from: Record<string, unknown> = all;
    let into: Record<string, unknown> = out;
    for (const [i, part] of path.entries()) {
      // already there in full (the namespace, or an earlier, shorter path): nothing to add, and the catalogue's
      // own objects are never written to
      if (into[part] === from[part]) break;
      if (i === path.length - 1) into[part] = value;
      else {
        into[part] ??= {};
        into = into[part] as Record<string, unknown>;
        from = from[part] as Record<string, unknown>;
      }
    }
  }
  return out;
}
