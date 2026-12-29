import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dotOf } from "./tray";

/**
 * What the viewfinder's screen must keep, read from its source as ui/motion-wiring.test.ts does: a live camera cannot run
 * under Node, but when it runs, what it may use and what moves is decided here.
 */
const read = (...path: string[]) => readFileSync(join(__dirname, ...path), "utf8");
const finder = read("viewfinder.tsx");
const reading = read("reading.tsx");
const screen = read("scanner-screen.tsx");

describe("a batch the phone keeps", () => {
  // (what is asked when, and what the scanner may open: scan/batch-start.test.ts)
  it("is asked about at the start by a sheet over the tabs, and no address opens it", () => {
    const question = read("kept-question.tsx");
    expect(read("..", "..", "app", "_layout.tsx")).toContain("<KeptQuestion />");
    expect(question).toContain("aSheetIsOpen() || Keyboard.isVisible()");
    // the scanner is a sheet itself: only once this one has gone
    expect(question).toMatch(/onGone=\{[^]*?router\.push\(ofScan \? "\/scan" : "\/scan-batch"\)/);
    expect(read("..", "..", "app", "scan-batch.tsx")).not.toContain("useLocalSearchParams");
    expect(screen).toContain("if (runtime.batchStart.mayOpen(userId, kept.answer))");
  });

  it("that is gone is said until OK is tapped: a swipe or the cross is not reading it", () => {
    expect(read("kept-batch.tsx")).toMatch(/dismiss\(\) \{[^}]*source\.told\(\)/);
    const question = read("kept-question.tsx");
    expect(question).toContain("onPress={read}");
    expect(question).toContain("onClose={close}");
    expect(question).toContain("const close = () => setOpen(false);");
  });

  it("that is gone is said in the single scanner too", () => {
    expect(screen).toContain('{!bulk && found?.status === "gone" ? keptCard : null}');
    expect(screen).toContain("keptCard ? (\n      keptCard\n");
  });

  it("and one scan: offered after the batch, never under its sheet, and opened by a tap alone", () => {
    const question = read("kept-question.tsx");
    expect(question).toContain("asked === null ? onDone?.() : undefined");
    expect(question).toContain('{batchDone ? <Question scope={scope} what="scan" /> : null}');
    expect(screen).toContain("const keptScan = useKept(runtime.scan,");
    expect(screen).toContain("if (runtime.scanStart.mayOpen(userId, keptScan.answer))");
    // before the camera runs, a kept one is looked for: a new photo would take its place
    expect(screen).toMatch(/!bulk \? \(\s*keptScan\.answer === null \? \(\s*<Loading/);
    // that a hard label was looked at is this screen's alone: a scan that is opened again asks again
    expect(read("scan-review.tsx")).toContain(
      'useState(() => vintageSource(result) !== "labelCheck")',
    );
    expect(read("scan-review.tsx")).toContain("const [labelSeen, setLabelSeen] = useState(false);");
    // what is chosen is the scan's own, so that it is kept with it
    expect(screen).toContain("const { place } = draft;");
    expect(screen).toContain("onPlace={flow.setPlace}");
    expect(screen).toContain("flow.setBottles({ quantity, priceCents, purchasedAt });");
    // both wait for a look at the household: the kept scan of one that was left goes with it
    expect(read("..", "account", "household-screen.tsx").split("scan.householdGone(")).toHaveLength(
      3,
    );
  });

  it("or cannot keep has a line of its own, on both screens, whatever else is said there", () => {
    expect(screen).toContain("{bulk ? <NotKept batch={batch} t={t} /> : null}");
    expect(read("batch-screen.tsx")).toContain("<NotKept batch={batch} t={t} />");
    for (const file of ["scanner-screen.tsx", "batch-screen.tsx"])
      expect(read(file)).not.toContain('t("mobile.batch.notKept")');
    expect(read("kept-batch.tsx")).toMatch(
      /batch\?\.kept === false[\s\S]*accessibilityLiveRegion="polite" tone="danger"/,
    );
  });
});
const list = read("batch-screen.tsx");
const live = read("..", "..", "device", "live-camera.tsx");
const review = read("scan-review.tsx");
const search = read("own-wine-search.tsx");

describe("a batch of 150 photos", () => {
  it("draws one part of the list and thirty photos in the tray at most", () => {
    expect(list).toContain("at === partShown ? (");
    expect(list).toContain("{part.map((item, index) => (");
    expect(list).not.toContain("{items.map(");
    expect(list).toContain("unplaced.slice(0, PART).map(");
    expect(finder).toContain("Array.from({ length: Math.min(count, IN_TRAY) }");
  });

  it("says when a limit has passed, and then names what the button reads, on both screens", () => {
    expect(list).toContain('if (stopOver(stop, now)) return t("mobile.batch.stop.over");');
    expect(list).toMatch(
      /stop\.reason === "resumed" \|\| stopOver\(stop, now\) \? \(\s*<Button\s+needsConnection/,
    );
    expect(screen).toContain("stopText(t, batch, locale, now, readOnly)");
  });

  it("refused halfway, the list says that what was read can be added, and offers to go on", () => {
    expect(list).toContain(
      'if (refusedHalfway(batch)) return t("mobile.batch.stop.refusedHalfway");',
    );
    expect(list).toContain('stop.reason !== "refused" || refusedHalfway(batch) ? (');
  });
});

describe("one's own wines in the review", () => {
  it("can be searched from every review, single and in a batch, until the wine is locked", () => {
    expect(review).toMatch(/\{!wineLocked \? \([\s\S]*label=\{t\("scan\.searchMine"\)\}/);
    expect(review).toContain("{searching && !wineLocked ? (");
    for (const at of [screen, list]) expect(at).toMatch(/<ScanReview[\s\S]*?scope=\{scope\}/);
  });

  it("is a sheet: nothing can be added under it, and no keyboard covers wines already found", () => {
    expect(search).toContain("<Sheet onClose={onClose} open");
    expect(search).toContain("autoFocus={!start}");
  });

  it("takes the place of a photo's one tap when its new wine nearly is one of theirs", () => {
    expect(list).toContain("nearOf(batch, item, own).length");
    expect(list).toContain("near={near}");
    expect(list).toMatch(
      /\{near > 0 \? \([\s\S]*?quick\.oneOfThese"\)\}\s+onPress=\{\(\) => onOpen\(null\)\}[\s\S]*?\) : wine \? \(/,
    );
    expect(list).toContain("made={made}"); // the review knows the same wines
  });
});

describe("the live camera", () => {
  it("runs only in front of the person: on this screen, the app in the foreground, nothing over it", () => {
    expect(finder).toContain("inFront({ focused, active, paused, shooting: state.shooting })");
    // taken off the screen, never paused: expo-camera does not say when a paused camera runs again
    expect(finder).toContain("const showing = showsCamera(state, running) && height > 0;");
    expect(finder).toContain("{showing ? (");
    expect(finder).toContain("if (showing) finder.shown(state.attempt);");
    expect(finder).toContain("key={state.attempt}");
    expect(live).not.toMatch(/\bactive=/);
    expect(finder).toContain('const live = running && state.phase === "live";');
    expect(finder).toContain("useEffect(() => finder.here(running), [finder, running]);");
    // in iOS's own event: away and back in one go is never drawn
    expect(finder).toContain("useAppActive(finder.interrupted)");
    expect(finder).toContain("return finder.close;");
    expect(finder).toContain("torch={state.light}");
    expect(screen).toContain("paused={away || about || looked !== null}");
  });

  it("shows the picture in the photo's own shape, cut off by the viewfinder: the photo comes whole", () => {
    expect(finder).toContain("frame={previewFrame(size)}");
    expect(live).toContain('style={{ position: "absolute", ...frame }}');
    expect(finder).toMatch(/finder: \{[^}]*overflow: "hidden"/);
  });

  it("asks for no metadata and no sound", () => {
    expect(live).toContain("exif: false");
    expect(live).toMatch(/\bmute\b/);
  });

  it("is not taken away from a photo inside it: by leaving, a swipe, the list, or a question of the batch", () => {
    expect(screen).toContain('mode === "bulk" ? finder.settled : undefined');
    expect(screen).toContain('ways.take("review", () => setList(true), finder.settled)');
    expect(screen).toContain('const done = () =>\n    leave("close"');
    expect(screen).toContain('const byHand = () => leave("byHand"');
    expect(screen).toContain("(list || (asks && !shooting))");
    expect(screen).toContain("gestureEnabled: !shooting");
  });

  it("shows which button waits for the photo, and leaves once", () => {
    for (const way of ["close", "byHand"]) expect(screen).toContain(`busy={waiting === "${way}"}`);
    expect(screen).toContain('reviewing: waiting === "review"');
    expect(screen).toContain("inFront: () => mounted() && navigation.isFocused()");
    expect(screen).toContain("if (focused) ways.back();");
    // no way back that goes round it
    const backs = screen.split("router.back()").length - 1;
    expect(backs).toBe(2);
    expect(screen).toContain('leave("close", () => router.back())');
  });

  it("offers no way back to it from the list while the list asks something", () => {
    expect(list).toContain("disabled={full || batch.saving || asksFirst(batch)}");
    expect(screen).toContain("const asks = asksFirst(batch);");
  });

  it("tells of a photo once there is one", () => {
    expect(finder).toContain('if (file && !bulk && mounted()) say(t("mobile.add.camera.taken"));');
    // the counter, the Review button and "full" go by the photos that are there
    expect(finder.split("const landed = bulk.photos.length;")).toHaveLength(3);
    expect(finder).toContain('t("scan.bulk.reviewCount", { count: landed })');
    expect(finder).toContain('t("scan.bulk.counter", { count: landed, limit: bulk.limit })');
    expect(screen).toMatch(/: landedFull\s*\? t\("mobile\.batch\.full"/);
    expect(list).toContain("useAnnounce(landedFull ?");
  });

  it("cuts off no word: Review becomes a symbol, and what stands in the frame makes room for itself", () => {
    expect(finder).toContain("const fits = word > 0 && word + 2 * PILL <= room;");
    expect(finder).toContain('<Icon name="checklist"');
    expect(finder).toContain("Math.max(LEAST, heightFor(said, CLEAR, tray))");
  });

  it("takes one photo for a double tap", () => {
    expect(finder).toContain("if (shut || finder.get().shooting) return;");
    expect(screen).toContain("once(() => start(source))");
  });

  it("gives its photo to the scan as the other two sources do: one way to the AI", () => {
    expect(screen).toContain("runtime.scan.start(userId, source)");
    expect(screen).toContain("runtime.batch.add(source)");
    expect(finder).not.toMatch(/scanLabel|\/api\//);
  });

  it("has a way out when refused, and iOS's own camera when it cannot start", () => {
    expect(finder).toContain("if (!live) return onSystemCamera();");
    expect(screen).toContain('onSystemCamera={() => void take("camera")}');
    expect(screen).toContain("Linking.openSettings()");
    expect(screen).toContain('router.replace("/add")');
  });
});

describe("the viewfinder's motion", () => {
  it("is on the native driver, and none under Reduce Motion, the flash included", () => {
    for (const source of [finder, reading]) expect(source).not.toMatch(/useNativeDriver: false/);
    expect(finder).toMatch(/if \(!reduced\) \{\s*flash\.setValue\(0\.9\);/);
    for (const part of ["Shown", "Frame", "Drop", "Pop"])
      expect(finder.split(`function ${part}(`)[1]?.split("\nfunction ")[0], part).toContain(
        "const reduced = useReducedMotion();",
      );
    expect(reading).toContain("{reduced ? (");
  });

  it("answers the press in the hand before the photo is there", () => {
    expect(finder.indexOf("Haptics.impactAsync")).toBeLessThan(finder.indexOf("onShoot({"));
  });
});

describe("a photo's mark in the tray", () => {
  it.each([
    ["waiting", "reading"],
    ["found", "ready"],
    ["check", "attention"],
    ["paused", "attention"],
    ["failed", "failed"],
    ["lost", "failed"],
    ["saved", "added"],
    ["dropped", null],
  ] as const)("%s is %s", (state, dot) => {
    expect(dotOf(state)).toBe(dot);
  });
});
