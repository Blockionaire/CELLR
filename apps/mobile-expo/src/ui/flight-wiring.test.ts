import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (...parts: string[]) => readFileSync(join(__dirname, "..", ...parts), "utf8");

describe("a wine's picture flying from its card to its page (the web's shared element)", () => {
  const flight = read("ui", "flight.tsx");
  const layout = read("app", "_layout.tsx");
  const wine = read("features", "cellar", "wine-screen.tsx");
  const faces = read("features", "cellar", "wine-flight.tsx");
  const floating = read("ui", "floating.tsx");

  it("flies over every page, on the native driver only, out of VoiceOver's and the finger's way", () => {
    expect(layout).toMatch(/waiting=\{opening\}\s+\/>[\s\S]*?<FlightLayer \/>/);
    expect(flight.match(/useNativeDriver: true/g)).toHaveLength(2);
    expect(flight).not.toMatch(/useNativeDriver: false/);
    const layer = flight.slice(flight.indexOf("export function FlightLayer"));
    expect(layer).toContain('importantForAccessibility="no-hide-descendants"');
    expect(layer).toContain('pointerEvents="none"');
    // nothing at all when nothing flies: nothing drawn, nothing animating
    expect(layer).toContain("if (!flight) return null;");
  });

  it("does not fly under Reduce Motion, either way", () => {
    expect(flight).toMatch(/launch\(faces: Faces\) \{\s+if \(reduced\) return;/);
    expect(flight).toContain("if (!reduced && still && rect) flights.back(key, rect);");
  });

  it("starts from every card that opens a wine with its picture: the list's, Home's shelves, dinner's answers", () => {
    const cards = read("features", "cellar", "wine-card.tsx");
    const home = read("features", "home", "home-screen.tsx");
    const tonight = read("features", "home", "tonight.tsx");
    const dinner = read("features", "dinner", "answer-screen.tsx");
    const hook = /const \{\s*ref: flightRef,\s*style: inFlight,\s*launch,?\s*\} = useWineFlight\(/g;
    expect(cards.match(hook)).toHaveLength(2);
    expect(home.match(hook)).toHaveLength(2);
    expect(tonight.match(hook)).toHaveLength(1);
    expect(dinner.match(hook)).toHaveLength(2);
    // it lifts off first, then the page is opened
    expect(cards.match(/launch\(picture\);\s+onOpen\(item\.vintageId\);/g)).toHaveLength(2);
    expect(home.match(/launch\(picture\);\s+onPress\(\);/g)).toHaveLength(2);
    expect(dinner.match(/launch\(picture\);\s+onPress\(\);/g)).toHaveLength(2);
    expect(tonight).toMatch(
      /launch\(\s+<BottlePortrait[\s\S]*?\/>,\s+\);\s+onOpen\(pick\.vintageId\);/,
    );
    // the picture it starts as is the card's own, in a view that hides it while it is in the air
    for (const file of [cards, home, tonight, dinner]) {
      expect(file).toMatch(/collapsable=\{false\}\s+ref=\{(i === current \? )?flightRef/);
      expect(file).toContain("inFlight");
    }
  });

  it("lands on the stage's bottle, or on its place while the page is still loading", () => {
    expect(wine).toMatch(/<FlightTo id=\{vintageId\}>\s+<TiltStage>/);
    expect(wine).toContain(
      '<FlightTo as="place" failed={Boolean(wine.error)} id={vintageId} style={STAGE_BOTTLE} />',
    );
    expect(wine).toContain("const flight = useFlightPage(vintageId);");
    // a page that could not be loaded gives up the bottle waiting on its place at once
    expect(flight).toContain("if (failed) flights.giveUp(id);");
    // the bottle it lands as is the stage's, the same size
    expect(faces).toContain("height={STAGE_BOTTLE.height}");
    expect(faces).toContain("width={STAGE_BOTTLE.width}");
    expect(wine).toContain("height={STAGE_BOTTLE.height}");
    expect(wine).toContain("width={STAGE_BOTTLE.width}");
  });

  it("flies home only by the back button, from a page at rest at its top: a back swipe is the finger's", () => {
    expect(wine).toContain("onBack={() => flyBack(scroll.atTop())}");
    // the bar calls it only when it goes back, not when it replaces a page opened without one before it
    expect(floating).toMatch(
      /if \(!router\.canGoBack\(\)\) return router\.replace\("\/"\);\s+onBack\?\.\(\);\s+router\.back\(\);/,
    );
    // a picture still on its way in is gone as soon as the page is not in front
    expect(flight).toContain("useFocusEffect(useCallback(() => () => flights.leave(key), [key]));");
  });
});

describe("the wine page in the shell's light", () => {
  const floating = read("ui", "floating.tsx");

  it("draws the band behind the clock in the same light, where the page asks for it", () => {
    expect(floating).toContain("const band = lit ? light : null;");
    expect(floating).toContain(
      "<View style={[styles.fill, { backgroundColor: colors.canvas }, band]} />",
    );
    expect(floating).toContain(
      "<LinearGradient colors={[edge, `${edge}00`]} style={styles.fade} />",
    );
  });
});
