import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The wine page's live parts, read from the source as ui/motion-wiring.test.ts does: a turning bottle, frosted glass
 * and a springing heart cannot run under Node, but what decides them is written here and must stay so.
 */
const read = (...path: string[]) => readFileSync(join(__dirname, "..", "..", ...path), "utf8");
const stage = read("features", "cellar", "tilt-stage.tsx");
const portrait = read("features", "cellar", "portrait.tsx");
const wine = read("features", "cellar", "wine-screen.tsx");
const glass = read("ui", "glass.tsx");
const transparency = read("ui", "transparency.ts");
const floating = read("ui", "floating.tsx");
const banner = read("ui", "banner.tsx");
const pkg = JSON.parse(read("..", "package.json")) as { dependencies: Record<string, string> };

describe("the bottle a finger turns", () => {
  it("is the wine page's, with the light on its glass", () => {
    expect(wine).toContain("<TiltStage shows={turns} take={context.runtime.turnHint.take}>");
    expect(wine).toContain("turn={turn}");
    expect(portrait).toContain("<Sheen glass={drawnGlass(wine.type, height)} turn={turn} />");
    // a library picture may have a background of its own: only the shade, kept to the picture as it is fitted
    expect(portrait).toContain(
      "<Sheen glass={pictureBody(box, height, aspect)} light={false} turn={turn} />",
    );
    // a bottle caught mid-swing stays where it is until the native side has said where that is
    expect(stage).toContain("turn.stopAnimation((angle) => grip.caught(angle));");
    expect(stage).toContain("if (angle !== null) turn.setValue(angle);");
  });

  it("takes only a sideways drag, stands still under Reduce Motion and swings back on the native driver", () => {
    expect(stage).toContain("enabled: !reduced");
    expect(stage).toContain("activeOffsetX: [-TILT_START, TILT_START]");
    expect(stage).toContain("failOffsetY: [-TILT_SLANT, TILT_SLANT]");
    expect(stage).toMatch(
      /if \(!reduced\) return;\s+turn\.stopAnimation\(\);\s+turn\.setValue\(0\);/,
    );
    expect(stage).toContain("useNativeDriver: true");
    expect(stage).not.toMatch(/useNativeDriver: false|Animated\.loop/);
  });
});

describe("frosted glass", () => {
  it("is expo-blur at exactly the version Expo Go 58 carries", () => {
    expect(pkg.dependencies["expo-blur"]).toBe("58.0.7");
  });

  it("turns solid under Reduce Transparency, and lies behind the round buttons and the saved banner", () => {
    expect(transparency).toContain("isReduceTransparencyEnabled");
    expect(transparency).toContain('"reduceTransparencyChanged"');
    expect(glass).toMatch(
      /\{solid \? \(\s+<View style=\{\[StyleSheet\.absoluteFill, \{ backgroundColor: colors\[tone\] \}\]\} \/>/,
    );
    expect(glass).toContain('pointerEvents="none"');
    expect(floating).toContain("<GlassFill radius={MIN_TOUCH / 2} />");
    expect(banner).toContain('<GlassFill radius={radii.sheet} tone="raised" />');
  });
});

describe("glass is never under a fading parent", () => {
  it("the banner rises from the screen's edge, and only fades (at once) under Reduce Motion", () => {
    expect(banner).toMatch(/const move = reduced\s+\? \{ opacity: shown \}\s+: \{\s+transform:/);
    expect(banner).toContain(
      "<Animated.View onLayout={(e) => setTall(e.nativeEvent.layout.height)} style={move}>",
    );
    // it waits below the edge by its own measured height, so a long message at the largest text goes out of sight
    expect(banner).toContain("outputRange: [bannerAway(bottom, tall, screen), 0],");
  });

  it("a round button dims only its symbol under Reduce Motion, never its glass", () => {
    expect(floating).toContain("dims={false}");
    expect(floating).toContain("reduced && pressed && !disabled ? PRESSED_STILL : null");
    expect(read("ui", "press.tsx")).toContain(
      "dims && reduced && pressed && !inactive ? PRESSED_STILL : null",
    );
  });
});

describe("the heart", () => {
  it("springs when it turns on, with a light tap, and not under Reduce Motion or when the page opens", () => {
    expect(wine).toContain("on={shownFavorite}");
    // cut off mid-spring (a failed write, a quick second tap), it is back at its own size at once
    expect(floating).toMatch(
      /if \(!springsOn\(before, on, reduced\)\) \{\s+size\.stopAnimation\(\);\s+size\.setValue\(1\);\s+return;/,
    );
    expect(floating).toContain("if (on === false)");
    expect(floating).toContain("Haptics.ImpactFeedbackStyle.Light");
  });
});

describe("at a glance", () => {
  it("rolls the number of bottles, and the tiles with a part further down go there", () => {
    expect(wine).toContain('<RollingNumber text={cell.value} variant="title" weight="medium" />');
    // the place is shown when a bottle has one (where-wiring.test.ts), else their part of the page
    expect(wine).toContain('to: facts.placeDetail ? "where" : "bottles"');
    expect(wine).toContain('to: "drink"');
    expect(wine).toContain('to: "worth"');
    expect(wine).toContain("animated: !reduced && !screenReader");
    // VoiceOver goes along, to the part's title
    expect(wine).toContain(
      'if (screenReader && title) AccessibilityInfo.sendAccessibilityEvent(title, "focus");',
    );
    // no empty wrapper (and its gap) when the worth has nothing to show
    expect(wine).toMatch(
      /\{insight\.data\?\.ready \? \(\s+<View onLayout=\{\(e\) => mark\("worth"/,
    );
    expect(wine).toContain('accessibilityRole="button"');
  });
});

describe("the glance sheets, as the web's", () => {
  const chart = read("features", "cellar", "drink-chart.tsx");
  const sheet = read("features", "cellar", "drink-sheet.tsx");
  const worth = read("features", "cellar", "worth-section.tsx");

  it("open from the drinking window and worth tiles; the bottles tile goes to its part", () => {
    expect(wine).toContain(
      'to === "where" ? showWhere() : to === "bottles" ? goTo("bottles") : setGlance(to)',
    );
    expect(wine).toContain('{glance === "drink" ? (');
    expect(wine).toContain("<DrinkSheet");
    expect(wine).toContain('{glance === "worth" ? (');
    expect(wine).toContain("<ValueSheet");
    expect(wine).toContain('setTimeout(() => goTo("worth"), MANAGE_AFTER_MS)');
  });

  it("move through the years on a chart that ticks once per year and holds the sheet while a finger is on it", () => {
    expect(sheet).toContain(
      'explore={{ selected: chosen, onSelect: setSelected, label: t("chooseYear") }}',
    );
    // after a refresh the chart, the buttons and the words use one year, kept to the window as it is now
    const keep = "const chosen = keepYear(selected, range);";
    const kept = sheet.indexOf(keep);
    expect(kept).toBeGreaterThan(0);
    // below it, `selected` appears once more, only as `selected: chosen`
    expect(sheet.slice(kept + keep.length).match(/\bselected\b/g)).toEqual(["selected"]);
    expect(sheet).toContain("phaseForYear(drink, chosen)");
    expect(chart).toContain("const next = scrub.to(model.pick, px);");
    expect(chart).toContain(
      "if (next === null) return;\n    if (tick) void Haptics.selectionAsync()",
    );
    // picking the point up on another year: the firm tick alone, not a year's tick with it
    expect(chart).toMatch(
      /ImpactFeedbackStyle\.Light\)\.catch\(\(\) => undefined\);\s+move\(event\.x, false\);/,
    );
    expect(chart).toContain("activateAfterLongPress: LONG_PRESS");
    expect(chart).toContain("failOffsetY: [-SCRUB_SLANT, SCRUB_SLANT]");
    // the drag and the lift each hold under their own name and let go only of their own
    expect(chart).toContain("const holdDrag = useSheetHold();");
    expect(chart).toContain("const holdLift = useSheetHold();");
    for (const who of ["Drag", "Lift"]) {
      expect(chart.match(new RegExp(`hold${who}\\(true\\)`, "g"))).toHaveLength(1);
      expect(chart.match(new RegExp(`hold${who}\\(false\\)`, "g"))).toHaveLength(1);
    }
    expect(chart).toMatch(
      /onFinalize: \(\) => \{\s+setHolding\(\(was\) => \(\{ \.\.\.was, drag: false \}\)\);\s+holdDrag\(false\);/,
    );
    expect(chart).toMatch(
      /onFinalize: \(\) => \{\s+setHolding\(\(was\) => \(\{ \.\.\.was, lift: false \}\)\);\s+holdLift\(false\);/,
    );
    expect(chart).not.toMatch(/\bhold\((true|false)\)/);
    // VoiceOver: an adjustable control with the year and its phase
    expect(chart).toContain('accessibilityRole="adjustable"');
    expect(chart).toContain(
      'accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}',
    );
  });

  it("the value sheet shows its pages and the way to change or look it up", () => {
    expect(worth).toContain("<WorthFacts view={view} />");
    expect(worth).toContain('label={worth === null ? tInsights("valueSet") : t("manage")}');
  });
});

describe("the wine page as it scrolls, with its actions pinned (the web's page)", () => {
  const motion = read("features", "cellar", "use-wine-scroll.ts");
  const title = read("features", "cellar", "wine-title.tsx");
  const bar = read("features", "cellar", "wine-bar.tsx");

  it("scrolls on the native driver, and the stage shrinks from its floor only when motion is welcome", () => {
    expect(wine).toContain("<Animated.ScrollView");
    expect(wine).toContain("onScroll={scroll.onScroll}");
    expect(wine).toContain("scrollEventThrottle={16}");
    expect(motion).toContain("{ useNativeDriver: true }");
    expect(motion).toMatch(/if \(reduced\) return null;/);
    expect(motion).toContain('transformOrigin: "bottom"');
    expect(wine).toContain("<Animated.View style={[styles.stage, scroll.stage]}>");
  });

  it("brings the name into the bar once its own line has gone under it, moving and never fading its glass", () => {
    expect(wine).toMatch(
      /<FloatingBar\s+lit\s+onBack=\{\(\) => flyBack\(scroll\.atTop\(\)\)\}\s+onLine=\{onLine\}\s+savedAt=\{savedAt\}\s+title=\{<WineTitle rise=\{scroll\.rise\} text=\{wine\.name\} \/>\}\s+>/,
    );
    expect(wine).toContain("onLayout={scroll.hero}");
    expect(wine).toContain("onLayout={scroll.name}");
    expect(motion).toContain(
      "titleRise(nameBottom, top + FLOATING_BAR + line, TITLE_SLOT, reduced)",
    );
    expect(title).toContain("transform: [{ translateY: rise }]");
    expect(title).not.toMatch(/opacity/);
    expect(title).toContain('overflow: "hidden"');
    // VoiceOver has the name as the page's own title already
    expect(title).toContain('importantForAccessibility="no-hide-descendants"');
    expect(floating).toContain("{title}");
  });

  it("shares the wine with the phone's own share sheet, beside the heart", () => {
    expect(wine).toContain('icon="square.and.arrow.up"');
    expect(wine).toContain("Share.share({ message:");
    // one sheet for a double tap, and the button works again once the sheet has closed (it does not leave the page)
    expect(wine).toMatch(/sharing\.open\(\s+\(\) =>\s+void Share\.share/);
    expect(wine).toContain(".finally(sharing.back)");
    expect(wine.indexOf('icon="square.and.arrow.up"')).toBeLessThan(
      wine.indexOf("on={shownFavorite}"),
    );
  });

  it("pins open (or add more), move, rate and edit to the foot of the screen, on glass, as one group", () => {
    const pinned = wine.slice(wine.indexOf("<WineBar"), wine.indexOf("</WineBar>"));
    expect(pinned).toMatch(/label=\{t\("open"\)\}\s+onPress=\{showOpen\}/);
    expect(pinned).toMatch(/label=\{t\("addMore"\)\}\s+onPress=\{addMore\}/);
    expect(pinned).toContain('label={t("move")}');
    expect(pinned).toContain("onPress={moveSome}");
    expect(pinned).toContain('label={tTasting("howWasIt")}');
    expect(pinned).toContain('label={t("edit")}');
    // they are no longer in the page as well
    const page = wine.slice(0, wine.indexOf("</Animated.ScrollView>"));
    expect(page).not.toContain("onPress={() => setRating(facts.rateTarget)}");
    expect(page).not.toContain('label={t("open")}');
    // VoiceOver reads its buttons by their own names: a role or label on a plain view says nothing on iOS
    const group = bar.slice(
      bar.indexOf("export function WineBar"),
      bar.indexOf("export function BarMain"),
    );
    expect(group).not.toMatch(/accessibilityRole|accessibilityLabel/);
    expect(bar).toContain("<GlassFill radius={0} />");
    expect(bar).toContain("paddingBottom: insets.bottom + space.sm");
    // no second bottle leaves from the bar while one is on its way back
    expect(pinned).toMatch(
      /<Button\s+needsConnection\s+disabled=\{puttingBack\}\s+icon="wineglass"/,
    );
    // the page leaves room for it, and the saved banner (with its queue and Undo) floats above it
    expect(wine).toContain("paddingBottom: space.xxl + barHeight");
    expect(wine).toMatch(/<SavedBanner\s+queue=\{saying\.pills\}\s+clear=\{barHeight\}/);
    expect(banner).toContain("const bottom = clear ? clear + space.sm : insets.bottom + space.lg;");
  });

  it("stands in the shell's page light, loading, loaded or known from the list only, with no fill of its own over it", () => {
    expect(wine).toContain('import { usePageLight } from "../../ui/page-light";');
    // the page starts at the top of the screen (no bar over the wine): the web's radial light
    expect(wine.match(/const light = usePageLight\(\);/g)).toHaveLength(2);
    expect(wine.match(/<View style=\{\[styles\.screen, light\]\}>/g)).toHaveLength(3);
    expect(wine).not.toMatch(/pageGlow/);
    expect(title).not.toMatch(/backgroundColor/);
  });
});

describe("a bottle that left the cellar", () => {
  const screen = read("features", "cellar", "wine-screen.tsx");

  it("is said by the pill: opened with its cork, taken out without, both with Undo", () => {
    // all that were opened at once go back by the one Undo on the pill
    expect(screen).toMatch(/flourish: "uncork",\s+action: undoOnPill\(\.\.\.fresh\)/);
    expect(screen).toContain("for (const result of all) undos.start(result, result.repeated);");
    expect(screen).toContain("setSaid(success(takenText(taken), { action: undoOnPill(out) }));");
    expect(screen.match(/flourish: "uncork"/g)).toHaveLength(1);
  });

  // what happens to two bottles at once is tested in undo.test.ts, with answers that come in any order
  it("puts each bottle back by its own Undo, and a failed one in the page, to be tried again for that bottle", () => {
    expect(screen).toContain("const { status } = await undos.run(of, async () => {");
    expect(screen).toContain("return writes.restore(of.bottleId, of.previous);");
    expect(screen).toContain('else if (status === "failed") undos.show(of.bottleId);');
    // several go back one by one: one that fails does not stop the others, and "back" is said only when all are
    expect(screen).toContain("for (const of of all) {");
    expect(screen).toContain('if (back) setSaid(success(tOpen("restored")));');
    expect(screen).toContain("onPress: () => void putBack(of),");
    expect(screen).not.toMatch(/undo\.reset|const undo = useWrite/);
  });

  it("lets no other bottle leave while one is on its way back", () => {
    expect(screen).toContain("if (puttingBack) return;");
    // the bar's Open and Move, the take-out button in the page, "Select bottles", and the count's minus and plus
    expect(screen.match(/disabled=\{puttingBack( \|\| many\.movingBack)?\}/g)).toHaveLength(5);
    expect(screen).toContain('if (puttingBack || more.state.status === "pending") return;');
  });

  it("keeps what is more to read in the page or the sheet: gone already, or the last of its vintage", () => {
    expect(screen).toContain("undos.start(result, result.repeated);");
    expect(screen).toMatch(/taken\.status === "out" &&\s+!taken\.repeated &&\s+!empties &&/);
  });
});

describe("opening several bottles, with how it was", () => {
  const sheet = read("features", "cellar", "open-sheet.tsx");
  const screen = read("features", "cellar", "wine-screen.tsx");

  // the run itself (order, retry with the same bottles, skipping one that left) is tested in open-many.test.ts
  it("opens them through open-many, quietly, and fetches the cellar once at the end", () => {
    expect(sheet).toContain("const run = await openEach({");
    expect(sheet).toContain("return write.run(() => writes.open(bottle.id, true), settledOpen);");
    expect(sheet.match(/void writes\.refresh\(\)\.catch\(\(\) => undefined\);/g)).toHaveLength(1);
    // the bottles of a run that has begun are held; never more than there are
    expect(sheet).toContain("const continuing = batch !== null && (going || allOpen);");
    expect(sheet).toContain("const these = continuing ? batch :");
    expect(sheet).toContain("const many = Math.min(count, Math.max(1, bottles.length));");
    expect(sheet).toContain("locked={locked || opened.length > 0}");
    expect(sheet).toContain("disabled={going || busy}");
    expect(sheet).toContain("locked={rating || (busy && (batch?.length ?? 1) > 1)}");
  });

  it("keeps what was opened, with its Undo, when the sheet is closed, also after the sheet has gone", () => {
    expect(sheet).toContain("if (opened.length === 0) return onClose();");
    expect(sheet).toContain(
      'onOpened(opened, said({ ratingLost: tasting.state.status === "failed" }));',
    );
    // closed during the open, and then the rating fails: the page still gets the bottles, and is told
    expect(sheet).toContain('if (saved.status === "failed" && !gone.current) return;');
    expect(sheet).toContain("return finish(run.opened, saved, base);");
  });

  it("sends a rating whose answer was lost once more when nobody is left to try, so Undo knows it", () => {
    expect(sheet).toMatch(
      /if \(first\.status === "failed" && first\.uncertain && gone\.current\)\s+return tasting\.run\(\(\) => writes\.saveTasting\(bottleId, input\)\);/,
    );
    // closing after such a failure sends it once more first, then tells the page with what it came to
    expect(sheet).toContain(
      "void sendRating(sent.bottleId, sent.tasting).then((saved) => finish(opened, saved, said()));",
    );
    expect(sheet).toContain("ratingUnsure: failed && saved.uncertain,");
  });

  it("counts what was skipped per run: a new run starts with nothing carried over", () => {
    expect(sheet).toContain("opened: continuing ? opened : [],");
    expect(sheet).toContain("refused: continuing ? refused : [],");
  });

  it("saves the rating for one bottle, chosen once, and tries it again with no bottle left to choose", () => {
    expect(sheet).toContain(
      "ratingFor ?? (rated.ok ? ratingTarget(run.opened, detail.tastings) : null)",
    );
    expect(sheet).toContain("const saved = await sendRating(target, rated.tasting);");
    expect(sheet).toContain("disabled={!selected && !allOpen}");
    expect(sheet).not.toMatch(/const submit = async \(\) => \{\s+if \(!selected\) return;/);
    expect(sheet).toContain('label={allOpen ? tCellar("open.saveRating") : t("submit")}');
    // a note that cannot be saved (a link, too long) is said before anything is opened
    expect(sheet.indexOf("if (!rated.ok && !rated.empty)")).toBeLessThan(
      sheet.indexOf("writes.open(bottle.id, true)"),
    );
  });

  it("takes back with Undo exactly the rating that open saved, before the bottle goes back", () => {
    expect(sheet).toContain("{ id: saved.result.id, updatedAt: saved.result.updatedAt }");
    expect(screen).toContain("if (of.rating) await writes.deleteTasting(of.bottleId, of.rating);");
    expect(screen.indexOf("writes.deleteTasting(of.bottleId, of.rating)")).toBeLessThan(
      screen.indexOf("return writes.restore(of.bottleId, of.previous);"),
    );
  });

  it("says what else happened: the rating, an older one kept, one lost, bottles skipped", () => {
    for (const key of [
      "open.rated",
      "open.ratedBefore",
      "open.ratingLost",
      "open.ratingUnsure",
      "open.refused",
    ])
      expect(screen).toContain(`tCellar("${key}"`);
  });
});

describe("one more, the same again", () => {
  const screen = read("features", "cellar", "wine-screen.tsx");
  const row = read("features", "cellar", "count-row.tsx");

  it("holds its key with its request until it has an answer, so a retry can never add twice", () => {
    // in a ref: a second tap reuses it at once, never a render late
    expect(screen).toContain(
      "const moreHeld = useRef<{ key: string; again: SameAgain } | null>(null);",
    );
    expect(screen).toContain(
      "const request = moreHeld.current ?? (again ? { key: randomUUID(), again } : null);",
    );
    expect(screen).toContain("moreHeld.current = request;");
    // let go only when it went through, or was refused for certain (nothing was added)
    expect(screen).toContain(
      'if (outcome.status === "failed" && !outcome.uncertain) moreHeld.current = null;',
    );
    expect(screen.match(/moreHeld\.current = null/g)).toHaveLength(2);
    expect(screen).not.toContain("randomUUID();");
  });

  it("is the same size, and there is no plus when the size is not known", () => {
    expect(screen).toContain("formatMl: same.formatMl,");
    expect(screen).toContain("onMore={again ? () => void addSame() : undefined}");
    // in the person's own notation: 37,5 cl in Dutch
    expect(screen).toContain("new Intl.NumberFormat(locale).format(told.sizeCl)");
    expect(row).toContain("{onMore ? (");
  });

  it("says when it may have been added already, or was, and when it has no place", () => {
    expect(screen).toContain('message={more.state.uncertain ? tAgain("maybe") : tAgain("failed")}');
    expect(screen).toMatch(/outcome\.result\.replayed\s+\? tAgain\("already"\)/);
    expect(screen).toContain('tAgain("addedUnplaced")');
  });

  it("is one adjustable element for VoiceOver in the open sheet, which reads its new number", () => {
    expect(row).toContain('accessibilityRole="adjustable"');
    expect(row).toContain("accessibilityValue={{ text: valueText }}");
    expect(row).toContain('if (nativeEvent.actionName === "increment") more();');
  });
});
