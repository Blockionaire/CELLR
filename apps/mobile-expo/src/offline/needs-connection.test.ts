import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast } from "../features/cellar/bottle-drawing";
import { over } from "../ui/page-light-model";
import { maison, MIN_TOUCH, noir, space, typeScale } from "../ui/tokens";

/**
 * WITHOUT A CONNECTION NOTHING CAN BE CHANGED (docs/mobile/SAVED-CELLAR.md), read from the source: every button of the
 * features either needs a connection or stands in the list below of those that only look, open a page, go back, or keep
 * to the phone. A new button that is in neither fails here: then decide which it is. The API client refuses a change
 * without a connection whatever a button does (api/client.test.ts).
 */
const SRC = join(__dirname, "..");
const read = (...path: string[]) => readFileSync(join(SRC, ...path), "utf8").replace(/\r\n/g, "\n");
const screens = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? screens(join(dir, entry.name))
      : entry.name.endsWith(".tsx")
        ? [join(dir, entry.name)]
        : [],
  );

/** Where the opening tag that starts at `from` ends: at a `>` outside braces that is not an arrow's. */
function endOfTag(source: string, from: number): number {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") depth--;
    else if (source[i] === ">" && depth === 0 && source[i - 1] !== "=") return i;
  }
  return source.length;
}

/** What a button is called, as the source writes it. */
function labelOf(tag: string): string {
  const at = /\b(?:label|title)=/.exec(tag);
  if (!at) return "?";
  const start = at.index + at[0].length;
  if (tag[start] === '"') return tag.slice(start + 1, tag.indexOf('"', start + 1));
  let depth = 0;
  let end = start;
  for (; end < tag.length; end++) {
    if (tag[end] === "{") depth++;
    else if (tag[end] === "}" && --depth === 0) break;
  }
  return tag
    .slice(start + 1, end)
    .replace(/\s+/g, " ")
    .trim();
}

const buttons = screens(join(SRC, "features")).flatMap((path) => {
  const source = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  return [...source.matchAll(/<(?:Button|RoundButton|BarButton|ListRow)[\s>]/g)]
    .map((m) => source.slice(m.index, endOfTag(source, m.index + m[0].length - 1)))
    .filter((tag) => tag.includes("onPress"))
    .map((tag) => ({
      file: relative(join(SRC, "features"), path).replaceAll("\\", "/"),
      label: labelOf(tag),
      marked: /\sneedsConnection\b/.test(tag),
    }));
});

/** The buttons that work without a connection: they look, go somewhere, or keep to the phone. */
const ONLY_LOOKS: Record<string, readonly string[]> = {
  "account/delete-account-screen.tsx": [
    't("mobile.profile.deleteAccount.signOutHere")',
    't("mobile.profile.deleteAccount.sortOut", { household: h.name })',
  ],
  "account/feedback-screen.tsx": ['t("feedback.done")', 't("feedback.another")'],
  "account/household-screen.tsx": ['t("common.retry")', 't("common.back")'],
  "account/households-screen.tsx": ["h.name"],
  "account/photo-placer.tsx": ['t("avatar.back")'],
  "account/profile-screen.tsx": [
    'data.displayName ?? t("profile.unnamed")',
    "household.name",
    't("profile.yourHouseholds")',
    't("wishlist.title")',
    't("ratings.title")',
    't("mobile.cellar.tiles.taste")',
    't("insightsPage.title")',
    't("profile.languageLabel")',
    't("mobile.profile.security")',
    't("mobile.profile.labelReading")',
    't("feedback.entryTitle")',
    "t(`mobile.profile.legal.${doc}`)",
    'signingOut ? t("mobile.shell.signingOut") : t("profile.signOut")',
    't("mobile.profile.deleteAccount.row")',
    't("profile.importLink")',
  ],
  "add/add-screen.tsx": [
    't("common.back")',
    't("mobile.add.wineGone.choose")',
    't("addBottle.change")',
    't("addBottle.continue")',
    't("addBottle.back")',
  ],
  "add/batch-screen.tsx": [
    't("scan.bulk.addMore")',
    't("mobile.batch.choose")',
    't("mobile.batch.end")',
    't("mobile.add.camera.settings")',
    'open ? t("mobile.batch.actions.closeEditor") : t("mobile.batch.actions.check")',
    't("mobile.batch.actions.countWith", { n: same.n })',
    't("mobile.batch.actions.separate")',
    't("mobile.batch.look")',
    't("mobile.batch.setAside.action")',
    't("mobile.add.fillIn")',
    't("mobile.batch.actions.drop")',
    't("mobile.batch.actions.confirm")',
    't("mobile.batch.quick.noVintage")',
    't("mobile.batch.quick.enterYear")',
    't("mobile.batch.quick.oneOfThese")',
    'open ? t("mobile.batch.place.close") : t("mobile.batch.place.change")',
    't("mobile.batch.openCellar")',
    'open ? t("mobile.batch.summary.cancel") : t("mobile.batch.summary.choosePlace")',
    // opens a part of a long list
    "partTitle(t, part)",
  ],
  "add/count-price-date.tsx": ['t("mobile.add.fields.today")', 't("addBottle.moreDetails")'],
  "add/done.tsx": ["anotherLabel", 't("addBottle.seeCellar")', 't("mobile.add.leave.done")'],
  // puts the country or region it names in the field, nothing more
  "add/fields.tsx": [
    't("addBottle.fieldCheck.yearKeep", { year: String(year) })',
    't("addBottle.placeCheck.use", { value: names[i]! })',
    't("addBottle.fieldCheck.makerKeep")',
  ],
  // what one tap puts right in a field of the form; and a label the person looked at, said on the phone only
  "add/check-list.tsx": ["fix", 't("bottleCheck.labelSeen")'],
  "add/kept-batch.tsx": [
    't("mobile.batch.kept.notNow")',
    't("mobile.batch.kept.open")',
    't("mobile.batch.kept.delete")',
    't("mobile.batch.kept.read")',
    't("mobile.batch.kept.startNew")',
    't("mobile.add.kept.open")',
    't("mobile.add.kept.delete")',
  ],
  "add/kept-question.tsx": [
    't("mobile.batch.kept.read")',
    't(ofScan ? "mobile.add.kept.open" : "mobile.batch.kept.open")',
    't(ofScan ? "mobile.add.kept.delete" : "mobile.batch.kept.delete")',
    't("mobile.batch.kept.notNow")',
  ],
  "add/own-wine-search.tsx": ['t("scan.noneOfThese")', 't("scan.review.closeSearch")'],
  // fill in, keep or take back the fields of this form, on the phone only; and open the licence's own page
  "add/record-suggestions.tsx": [
    "`${hit.producer} · ${hit.name}`",
    't("bottleCheck.record.without", { provider: provider.name })',
    't("addBottle.placeCheck.use", { value: said })',
    't("scan.records.licenseLink", { license: provider.license })',
  ],
  "add/scan-review.tsx": [
    't("scan.review.useMatch", { wine: `${review.match.producer} ${review.match.name}`, })',
    'review.status === "choose" ? t("scan.noneOfThese") : t("scan.notThisOne")',
    't("scan.searchMine")',
  ],
  "add/scan-wish.tsx": ['t("scan.another")', 't("wishlist.seeWishlist")'],
  "add/scanner-screen.tsx": [
    't("mobile.batch.single")',
    'bulk ? t("common.close") : leaveLabel(t, draft, filledIn(draft))',
    't("mobile.batch.continue", { count: open.length })',
    't("mobile.batch.continue", { count: found.photos })',
    't("mobile.add.byHand")',
    // fills in the photo's wine here, before anything is sent
    't("mobile.add.fillIn")',
    't("mobile.add.camera.settings")',
    't("scan.tryAnother")',
    't("mobile.add.scan.discard")',
  ],
  "add/tray-photo.tsx": ['t("scan.bulk.review")', 't("scan.bulk.removePhoto")'],
  "add/which-wine.tsx": [
    'typed ? t("addBottle.newWineFromQuery", { name: typed }) : t("addBottle.newWine")',
    't("addBottle.scanTitle")',
    "`${wine.producer} ${wine.name}`",
    't("wineSearch.retry")',
    't("addBottle.continue")',
    't("addBottle.back")',
  ],
  "cellar/cellar-racks.tsx": ['t("mobile.places.floor.open")'],
  "cellar/cellar-screen.tsx": ['t("clearSearch")'],
  "cellar/filter-sheet.tsx": ['t("reset")', 't("show", { count: matches })'],
  "cellar/history-screen.tsx": ['tCellar("historyEmptyAction")'],
  "cellar/merge-sheet.tsx": ['tCellar("historyEmptyAction")', 'tCommon("back")'],
  "cellar/parts.tsx": ['tCellar("noStars")'],
  "cellar/ratings-section.tsx": ['t("howWeScore")', 't("citationLink")'],
  "cellar/sources-section.tsx": ['t("creditMore")'],
  "cellar/many-bottles.tsx": ['t("done")', 't("done")'],
  "cellar/take-out-sheet.tsx": ['tBulk("done")', 'tCommon("back")'],
  // where it lies is in the saved copy too
  "cellar/where-screen.tsx": ['t("mobile.places.floor.open")'],
  "cellar/wine-basics.tsx": ['t("vintage.whereShow")', 't("offline.retry")'],
  "cellar/wine-screen.tsx": ["many.selectAll.label", 'tCellar("share", { wine: name })'],
  "cellar/worth-section.tsx": [
    'tCellar("ai.aboutValue")',
    'worth === null ? tInsights("valueSet") : t("manage")',
  ],
  "consent/consent-panel.tsx": [
    't("aiConsent.decline")',
    't("mobile.add.byHand")',
    't("scan.tryAgain")',
    't("mobile.consent.readNow")',
  ],
  "dinner/answer-screen.tsx": ['t("cellar.emptyScan")', 't("mobile.dinner.another")'],
  "friends/entry.tsx": ['t("friends.entryTitle")'],
  "friends/find-card.tsx": ['t("friends.findButton")', 't("friends.view")'],
  "friends/friend-screen.tsx": ['t("friends.back")'],
  "friends/me-card.tsx": ['t("common.cancel")', 't("common.share")'],
  "friends/recommend.tsx": ['t("mobile.friends.recommendStop")', 't("friends.manageFriends")'],
  "friends/safety-sheet.tsx": ['t("feedback.done")'],
  "friends/sharing-card.tsx": ['t("common.cancel")'],
  "home/home-screen.tsx": [
    "unplacedLine(t, unplaced)",
    't("home.ratingsTitle")',
    "spaceLine(t, model.space)",
  ],
  "import/import-screen.tsx": [
    't("import.chooseOther")',
    't("import.openCellar")',
    't("mobile.import.openHistory")',
  ],
  "insights/figures.tsx": ["row.title"],
  "insights/insights-screen.tsx": ['p("emptyAction")', 'p("toCellar")'],
  "intro/intro-screen.tsx": ['t("skip")', 'page === LAST ? t("signIn") : t("next")'],
  "onboarding/onboarding-screen.tsx": [
    't("mobile.onboarding.checkAgain")',
    'signingOut ? t("mobile.shell.signingOut") : t("mobile.shell.signOut")',
    't("mobile.profile.deleteAccount.row")',
    't("common.continue")',
    // whether there is a list to bring over: remembered in memory, nothing is sent (list-wish.ts)
    't("mobile.onboarding.list.yes")',
    't("mobile.onboarding.list.no")',
  ],
  "photo/photo-steps.tsx": ["words.discard", 'tCommon("cancel")'],
  "places/edit-screen.tsx": ['t("mobile.places.backToPlaces")', 't("placement.zonesTitle")'],
  "places/move-many-screen.tsx": ['t("common.back")'],
  "places/move-screen.tsx": ['t("mobile.places.backToPlaces")'],
  // taking back a change to the form, and keeping a place already made as it is: on the phone only
  "places/fridge-picker.tsx": [
    't(fridge ? "mobile.places.fridge.another" : "mobile.places.fridge.choose")',
    't("mobile.places.fridge.notListed")',
  ],
  "places/new-place-form.tsx": ['t("builder.undo")', 't("builder.keepBasic")'],
  "places/place-picker.tsx": ['notPlaced.label ?? t("mobile.places.picker.notPlaced")'],
  "places/place-screen.tsx": ['t("mobile.places.backToPlaces")'],
  "places/rack3d/rack-3d-view.tsx": ['t("smart3d.wineDetails")', 't("showcase.putBack")'],
  "places/wont-fit.tsx": ["wineLine(bottle)"],
  "places/zones-screen.tsx": ['t("common.back")', 't("builder.undo")'],
  "ratings/ratings-screen.tsx": [
    't("ratings.emptyAction")',
    't("ratings.toTaste")',
    't("ratings.more", { count: Math.min(PAGE, list.length - shown) })',
  ],
  "report/report-button.tsx": ['t("feedback.done")'],
  "security/pin-offer-sheet.tsx": ['t("pin.notNow")'],
  "security/security-screen.tsx": ['t("common.retry")', 't("common.cancel")'],
  "taste/preferences-sheet.tsx": ['t("taste.onboarding.skipQuestion")'],
  "taste/for-you.tsx": ["exampleTitle(item)"],
  "taste/taste-screen.tsx": ['t("mobile.mine.taste.show")', 't("taste.toRatings")'],
  "wishlist/add-wish-screen.tsx": [
    't("wishlist.back")',
    't("wishlist.addAnother")',
    't("wishlist.seeWishlist")',
  ],
  "wishlist/arrange-sheet.tsx": [
    't("cellarFilters.reset")',
    't("cellarFilters.show", { count: found })',
  ],
  "wishlist/want-again.tsx": ['t("wishlist.savedTitle")'],
  "wishlist/wish-screen.tsx": ['t("wishlist.seeWishlist")', "formatVintage(v.year)"],
  "wishlist/wishlist-screen.tsx": ['t("mobile.mine.wishlist.clearSearch")'],
};

describe("the buttons", () => {
  it("each need a connection, or are known to change nothing", () => {
    expect(buttons.length).toBeGreaterThan(200);
    const unknown = buttons.filter((b) => !b.marked && !ONLY_LOOKS[b.file]?.includes(b.label));
    expect(unknown.map((b) => `${b.file}: ${b.label}`)).toEqual([]);
  });

  it("are not listed when they are gone or need a connection after all", () => {
    const looks = new Set(buttons.filter((b) => !b.marked).map((b) => `${b.file}: ${b.label}`));
    const listed = Object.entries(ONLY_LOOKS).flatMap(([f, labels]) =>
      labels.map((l) => `${f}: ${l}`),
    );
    expect(listed.filter((entry) => !looks.has(entry))).toEqual([]);
  });

  it("are off with the reason in words, also for VoiceOver", () => {
    const button = read("ui", "button.tsx");
    expect(button).toMatch(/useConnected\(\{\s+needsConnection: true,/);
    for (const file of ["ui/list-row.tsx", "ui/floating.tsx", "features/cellar/wine-bar.tsx"])
      expect(read(file), file).toMatch(/useConnected\(\{\s+needsConnection,/);
    const hooks = read("ui", "use-connection.ts");
    expect(hooks).toContain('t("needsConnection")');
    expect(hooks).toContain("const reason = useOffReason(needsConnection);");
  });

  it("keep their height when the reason comes, so nothing under a finger moves", () => {
    for (const file of ["ui/button.tsx", "ui/list-row.tsx"])
      expect(read(file), file).toContain("twoLines: { paddingVertical: space.xxs },");
    // the label and the reason in the height of the label alone, at the usual text size
    const lines = typeScale.body.lineHeight + typeScale.small.lineHeight + 2 * space.xxs;
    expect(lines).toBeLessThanOrEqual(48);
    expect(lines + space.xxs).toBeLessThanOrEqual(MIN_TOUCH + 8);
  });
});

describe("what is not a plain button", () => {
  it("is off as well: hearts, drags, plus and minus, a new place, a spot, the language, the one-photo scan, an import's scale", () => {
    const of = (file: string) => read("features", file);
    expect(of("cellar/cellar-screen.tsx")).toContain("const offline = useOffline();");
    expect(of("cellar/count-row.tsx")).toContain("const off = disabled || reason !== null;");
    expect(of("cellar/count-row.tsx").match(/needsConnection: true/g)).toHaveLength(2);
    expect(of("places/list-screen.tsx").match(/disabled=\{reason !== null\}/g)).toHaveLength(2);
    expect(of("places/move-screen.tsx")).toContain("disabled={write.busy || offline}");
    expect(of("places/move-many-screen.tsx")).toContain("disabled={write.busy || offline}");
    expect(of("places/place-screen.tsx")).toContain("heldBack({ offline, saving: write.busy })");
    expect(of("places/place-screen.tsx")).toMatch(/if \(offline\) \{[^}]*kind: "offline"/);
    // an empty spot of a rack is not even a button: nothing to add or move is offered
    expect(of("places/fill-spot-sheet.tsx")).toContain("fill: off ? undefined : fill,");
    expect(of("account/language-screen.tsx")).toContain("disabled={write.busy || offline}");
    expect(of("add/scanner-screen.tsx")).toContain("(!bulk && readOnly)");
    // another scale is worked out by the server again
    expect(of("import/import-screen.tsx")).toContain("disabled={busy !== null || offline}");
  });

  it("an import: choosing the file, bringing it over and looking whether it came in need a connection", () => {
    const marked = buttons.filter((b) => b.file === "import/import-screen.tsx" && b.marked);
    expect(marked.map((b) => b.label)).toEqual([
      'reading ? t("import.reading") : t("import.choose")',
      'nothing ? t("import.nothingToBring") : t("import.confirm")',
      'busy ? t("mobile.import.unsure.checking") : t("mobile.import.unsure.check")',
    ]);
  });

  it("sends a change again only with a connection", () => {
    for (const [file, again] of [
      ["cellar/ai-ask.tsx", "ask.again"],
      ["cellar/cellar-screen.tsx", "toggleFavorite(wish.wineId, wish.on)"],
      ["cellar/wine-screen.tsx", "addSame()"],
      ["photo/photo-steps.tsx", "flow.retry()"],
    ] as const) {
      const source = read("features", file).replace(/\s+/g, " ");
      const at = source.indexOf(`${again}, `, source.indexOf("label: "));
      expect(source.slice(at, at + again.length + 50), file).toContain("needsConnection: true");
    }
  });
});

describe("one answer to whether there is a connection", () => {
  it("for the buttons, the drags, the banner and the API client", () => {
    expect(read("ui", "states.tsx")).toContain("export const useOffline = useReadOnly;");
    expect(read("ui", "offline-banner.tsx")).toContain("useReadOnly()");
    expect(read("runtime.ts")).toContain("mayWrite: () => !connection.readOnly()");
    expect(read("runtime.ts")).toContain("onAnswer: connection.answered");
    // a page over the tabs that is made from the saved list has the banner of its own
    expect(read("features", "dinner", "answer-screen.tsx")).toContain("<OfflineBanner />");
    // nothing else asks the iPhone for itself
    for (const path of screens(SRC))
      expect(readFileSync(path, "utf8"), path).not.toContain("useNetworkState");
  });

  it("says that it is a saved copy and from when, on the banner and on a wine's page", () => {
    expect(read("ui", "offline-banner.tsx")).toContain('tShell("savedCopy", { when: savedWhen(');
    // on a wine's page the one line says that page's own time, not the list's as well
    const banner = read("ui", "offline-banner.tsx");
    expect(banner).toMatch(/page !== undefined\s+\? tShell\("savedPage"/);
    expect(read("ui", "states.tsx")).not.toContain("savedPage");
    expect(read("features", "cellar", "wine-bar.tsx")).toContain(
      "<OfflineBanner page={savedAt} />",
    );
    expect(read("features", "cellar", "wine-screen.tsx")).toContain(
      "<WineBar onHeight={setBarHeight} savedAt={savedAt}>",
    );
    expect(read("features", "cellar", "wine-screen.tsx")).toContain(
      "savedAt={readOnly ? wine.dataUpdatedAt : undefined}",
    );
  });
});

describe("a wine's page that is shown before the server answered", () => {
  it("is read only with everything on it once it says so, and nothing else is", () => {
    expect(read("features", "cellar", "wine-screen.tsx")).toMatch(
      /const ahead = usePageAhead\(vintageId\);[\s\S]*?<PageAhead\.Provider value=\{ahead\}>\s+<Wine\s/,
    );
    const hooks = read("ui", "use-connection.ts");
    expect(hooks).toContain('return useContext(PageAhead) === "said" || all;');
    expect(hooks).toContain(
      'return said.includes(vintageId) ? "said" : ahead.includes(vintageId) ? "quiet" : "no";',
    );
    expect(read("offline", "connection.ts")).toContain(
      'readOnly: () => state.phoneOffline || state.copy === "shown",',
    );
  });
});

describe("a press on a page that waits in silence", () => {
  it("waits for the answer, on every button that changes something, and shows it", () => {
    const hooks = read("ui", "use-connection.ts");
    expect(hooks).toContain('const held = needsConnection && stage === "quiet";');
    expect(hooks).toContain("press: held ? () => heldPress.hold(by, what) : onPress");
    for (const file of [
      "ui/button.tsx",
      "ui/list-row.tsx",
      "ui/floating.tsx",
      "features/cellar/wine-bar.tsx",
      "features/cellar/count-row.tsx",
    ]) {
      expect(read(file), file).toMatch(/useConnected\(/);
      expect(read(file), file).toContain("<ActivityIndicator");
      expect(read(file), file).toMatch(/busy: (?:busy \|\| )?waits|\|\| waits;/);
    }
  });

  it("a form filled from a part of the page waits until that part itself was fetched again", () => {
    const wine = read("features", "cellar", "wine-screen.tsx");
    expect(wine).toMatch(
      /<UntilFetched\s+fetching=\{extras\.isFetching\}\s+part="extras"[\s\S]{0,200}?\{\(off\) => \(\s+<Button\s+needsConnection[\s\S]{0,400}?disabled=\{off\}[\s\S]{0,200}?setAbout\(bottle\)/,
    );
    expect(wine.match(/setAbout\(bottle\)/g)).toHaveLength(1);
    expect(wine).toContain("fetching={insight.isFetching}");
    expect(read("features", "cellar", "worth-section.tsx")).toMatch(
      /<UntilFetched fetching=\{fetching\} part="insight" [\s\S]{0,120}?disabled=\{off\}[\s\S]{0,200}?setSheet\("own"\)/,
    );
  });

  it("ends with the session and when the app leaves the front", () => {
    const runtime = read("runtime.ts");
    expect(runtime).toContain(
      "watchPhone(connection, savedCopies, everythingKept, batch, heldPress);",
    );
    expect(runtime).toContain("dropPress: () => heldPress.drop(),");
  });

  it("stops with another press, and when the page is left", () => {
    expect(read("ui", "press.tsx")).toContain("heldPress.drop();");
    expect(read("ui", "list-row.tsx")).toContain("heldPress.drop();");
    expect(read("ui", "use-connection.ts")).toContain(
      "useEffect(() => () => heldPress.drop(by), [by]);",
    );
    expect(read("features", "cellar", "wine-screen.tsx")).toContain(
      "if (!inView) heldPress.drop();",
    );
  });
});

describe("the offline line", () => {
  const banner = read("ui", "offline-banner.tsx");
  it("has one voice, however many of it are on screen", () => {
    expect(banner.match(/announceForAccessibility/g)).toHaveLength(1);
    expect(banner).toContain("useEffect(() => voice.words(line, words), [line, words]);");
  });

  it("is solid and readable in light and dark, whatever scrolls under it", () => {
    expect(banner).toContain("backgroundColor: over(colors.peakBg, colors.canvas),");
    for (const colors of [maison, noir]) {
      const under = over(colors.peakBg, colors.canvas);
      expect(under).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrast(colors.peakInk, under)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("stands once on a place, a new place and managing one, which lie over the tabs and their line", () => {
    for (const [file, page] of [
      ["place-screen", "Place"],
      ["new-screen", "NewPlace"],
      ["edit-screen", "EditPlace"],
    ] as const) {
      const source = read("features", "places", `${file}.tsx`);
      expect(source, file).toMatch(new RegExp(`<UnderOfflineLine>\\s+<${page} `));
      expect(source.match(/<UnderOfflineLine>/g), file).toHaveLength(1);
      expect(source, file).not.toMatch(/<OfflineBanner|lookOnly/);
    }
    // a refresh that failed is the same news a second time
    expect(read("features", "places", "place-screen.tsx")).toContain(
      "{racks.error && !offline ? <StaleNote",
    );
    // moving says it in the page itself, above its button, and has no second line
    for (const file of ["move-screen.tsx", "move-many-screen.tsx"]) {
      const source = read("features", "places", file);
      expect(source.match(/mobile\.shell\.lookOnly/g), file).toHaveLength(1);
      expect(source, file).not.toMatch(/OfflineBanner|UnderOfflineLine/);
    }
  });

  it("stands at the foot of a wine's page, over its buttons: coming or going it moves nothing on the page", () => {
    const wine = read("features", "cellar", "wine-screen.tsx");
    expect(read("ui", "floating.tsx")).not.toContain("<OfflineBanner");
    // pinned to the foot: it grows upwards, its buttons below the line stay where they are
    const bar = read("features", "cellar", "wine-bar.tsx");
    expect(bar).toMatch(/<OfflineBanner page=\{savedAt\} \/>\s+<View style=\{styles\.row\}>/);
    expect(bar).toMatch(/bar: \{\s+position: "absolute",\s+left: 0,\s+right: 0,\s+bottom: 0,/);
    // the page's top knows nothing of it, and its end has room for all of the bar
    expect(wine).toContain(
      "{ paddingTop: insets.top + spacing.gutter, paddingBottom: space.xxl + barHeight }",
    );
    // still loading, or not on this phone: there is no such bar, so it stands at the foot by itself
    expect(wine.match(/<OfflineFoot \/>\s+\{landing\}/g)).toHaveLength(2);
  });
});

describe("what a copy cannot say", () => {
  it("is said: that the cellar is too large for one, and nothing about links it leaves out", () => {
    expect(read("ui", "states.tsx")).toContain('useCopyTooLarge() ? tShell("copyTooLarge") : null');
    expect(read("features", "cellar", "worth-section.tsx")).toMatch(
      /\{links\.length > 0 \? \([\s\S]*\) : looked\.sources\.length > 0 \? null : \([^)]*<Text tone="ink2" variant="caption">\s*\{t\("valueNoSources"\)\}/,
    );
  });
});

describe("a wine's page without a connection", () => {
  const wine = read("features", "cellar", "wine-screen.tsx");
  const basics = read("features", "cellar", "wine-basics.tsx");
  it("is there or says it is not saved, a moment later, whether or not its request ever fails", () => {
    // what it shows and says is `emptyPage` (features/cellar/basics.test.ts)
    expect(wine).toMatch(
      /emptyPage\(\{\s+failed: wine\.error !== null,\s+phoneOffline: usePhoneOffline\(\),\s+readOnly,\s+late: useLate\(readOnly && !wine\.data\),\s+known: known !== null,/,
    );
    expect(wine).toContain('if (!wine.data && known && shows === "basics")');
    expect(wine).toMatch(
      /\{shows === "failure" \? \([\s\S]*?notSaved=\{tShell\("notSaved"\)\}[\s\S]*?<Loading /,
    );
    // nor does a picture on its way hang over it
    expect(wine).toContain('failed={shows !== "loading"}');
    expect(basics).toMatch(/READ_WITHIN_MS = (\d{1,3});/);
    expect(basics).toMatch(/<View style=\{styles\.page\}>\s+\{missing \? \(\s+<Notice/);
    expect(read("runtime.ts")).toContain("offline: { now: () => connection.get().phoneOffline,");
  });

  it("is busy, and does not say it is not saved, while its request is still on its way", () => {
    expect(wine).toContain("missing={missing}");
    expect(basics).toContain("busy={retrying || !missing}");
  });

  it("does not say 'not saved yet' of a cellar that is too large to save", () => {
    expect(read("ui", "states.tsx")).toMatch(
      /offline \? \(!tooLarge && notSaved\) \|\| t\("body"\) : message/,
    );
    expect(basics).toContain(
      't(tooLarge ? "mobile.shell.copyTooLarge" : "mobile.shell.savedPartly")',
    );
  });
});

describe("filling the copy", () => {
  it("gives way to the person and to the camera, and Profile says how far it is", () => {
    const runtime = read("runtime.ts");
    expect(runtime).toContain("onWaiting: busy.waiting");
    expect(runtime).toContain("const busy = createBusy([scans, batches]);");
    expect(runtime).toMatch(/createSavedCopies\(\{[\s\S]*?\n {4}busy,\n/);
    expect(runtime).toContain("labelPictures: createLabelPictures(");
    expect(runtime).toContain("progress: copyProgress");
    expect(read("features", "account", "profile-screen.tsx")).toContain("<OfflineLine />");
  });
});

describe("the shell", () => {
  it("keeps the launch scene until the copy is read, and only then shows a screen", () => {
    const layout = read("app", "_layout.tsx");
    expect(layout).toContain('useCopyState() === "looking"');
    expect(layout).toContain("me.isPending || (looking && me.data === undefined)");
  });

  it("throws the copy away when a screen crashed on it", () => {
    expect(read("ui", "error-boundary.tsx")).toContain("savedCopies.crashed()");
    expect(read("app", "_layout.tsx")).toContain("export const ErrorBoundary = AppErrorBoundary;");
  });

  it("hands on what the iPhone says of its connection and of the app being in front", () => {
    expect(read("runtime.ts")).toContain(
      "watchPhone(connection, savedCopies, everythingKept, batch, heldPress)",
    );
  });
});
