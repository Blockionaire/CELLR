import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BOOT,
  FONTS_AT_MOST,
  GLASS,
  PASSES,
  PASSING,
  ROOMS,
  SPLASH_AT_MOST,
  THREAD,
} from "./boot-model";
import { hero, maison, noir } from "./tokens";

/**
 * What stands on the screen before the page does, and what arrives on it: the launch scene, the blocks of a page that
 * is coming, the message pill, a bottle that settles. Read from the source as motion-wiring.test.ts does.
 */
const source = (...path: string[]) =>
  readFileSync(join(__dirname, "..", ...path), "utf8").replace(/\r\n/g, "\n");
const web = (...path: string[]) =>
  readFileSync(join(__dirname, "..", "..", "..", "web", "src", ...path), "utf8").replace(
    /\r\n/g,
    "\n",
  );
const boot = source("ui", "boot.tsx");
const layout = source("app", "_layout.tsx");
const skeleton = source("ui", "skeleton.tsx");
const loading = source("ui", "loading.tsx");
const glass = source("ui", "filling-glass.tsx");
const banner = source("ui", "banner.tsx");
const settle = source("ui", "settle.tsx");
const uncork = source("ui", "uncork.tsx");
const done = source("features", "add", "done.tsx");

describe("the launch", () => {
  it("goes on from the system's splash screen: the same glass, as large, on the same canvas", () => {
    const config = readFileSync(join(__dirname, "..", "..", "app.config.ts"), "utf8");
    expect(config).toContain(`imageWidth: ${GLASS},`);
    expect(config).toContain(`backgroundColor: "${maison.canvas}"`);
    expect(config).toContain(`backgroundColor: "${noir.canvas}"`);
    for (const file of ["splash-icon.png", "splash-icon-dark.png"]) {
      expect(config).toContain(`./assets/${file}`);
      expect(glass).toContain(`../../assets/${file}`);
    }
    expect(boot).toContain("<FillingGlass onDrawn={onDrawn} />");
    expect(boot).toContain("backgroundColor: colors.canvas,");
  });

  it("never makes anyone wait: the page is built underneath, and takes taps while the scene dissolves", () => {
    // the scene lies over the stack, which is there from the start
    expect(layout).toMatch(
      /<\/Stack>\s+<Boot\s+covered=\{covered\}\s+label=\{t\("shell\.opening"\)\}\s+onDrawn=\{onDrawn\}\s+onGone=\{uncover\}\s+waiting=\{opening\}\s+\/>/,
    );
    expect(boot).toContain('pointerEvents={waiting ? "auto" : "none"}');
    expect(boot).toContain("accessibilityElementsHidden={!waiting}");
    expect(BOOT.dissolve).toBeLessThanOrEqual(420);
    // the system's splash screen goes even if the glass never says that it is drawn
    expect(layout).toContain("setTimeout(goLive, SPLASH_AT_MOST)");
    expect(SPLASH_AT_MOST).toBeLessThanOrEqual(300);
    // nor for fonts that neither load nor fail
    const fonts = source("ui", "fonts.ts");
    expect(fonts).toContain("setTimeout(() => setLate(true), FONTS_AT_MOST)");
    expect(fonts).toContain("return loaded || error !== null || late;");
    expect(FONTS_AT_MOST).toBeLessThanOrEqual(3000);
    expect(glass).toMatch(/const outline = \(\) => \{\s+setDrawn\(true\);\s+onDrawn\?\.\(\);/);
    expect(glass).toContain("onError={outline}");
    expect(glass).toContain("onLoad={outline}");
    expect(boot).toContain("if (!waiting) onDrawn();");
  });

  it("cuts between the first screens while it is there, so a wrong one never slides out under a fading cover", () => {
    expect(layout).toContain("const { covered, uncover } = useCover(opening);");
    expect(layout).toContain('const first = { animation: covered ? "none" : "default" } as const;');
    for (const name of ["(tabs)", "onboarding", "sign-in"])
      expect(layout).toContain(`<Stack.Screen name="${name}" options={first} />`);
    // the introduction too, which otherwise fades in
    expect(layout).toContain(
      '<Stack.Screen name="intro" options={{ animation: covered ? "none" : "fade" }} />',
    );
    // still covered in the very render in which the waiting ends, and until the scene has dissolved
    expect(boot).toContain(
      "return { covered: covered || waiting, uncover: () => setCovered(false) };",
    );
    expect(boot).toContain("if (finished) onGone();");
  });

  it("stops everything that repeats when the waiting ends, and repeats nothing under Reduce Motion", () => {
    expect(boot).toContain("if (!waiting) return;");
    expect(boot).toContain("for (const animation of all) animation.stop();");
    const still = boot.indexOf("if (!reduced) {");
    for (
      let at = boot.indexOf("Animated.loop");
      at >= 0;
      at = boot.indexOf("Animated.loop", at + 1)
    )
      expect(at).toBeGreaterThan(still);
    expect(boot).not.toMatch(/useNativeDriver: false/);
  });

  it("has the web's room, light and times", () => {
    const css = web("app", "globals.css");
    for (const stop of ["#3a0f1a 0%", "#1a0b10 55%", "#0e090b 100%"]) {
      expect(css).toContain(stop);
      expect(ROOMS.dark.room).toContain(stop);
    }
    expect(hero.gold).toBe("#e3c285"); // rgb(227 194 133): the thread's light
    expect(BOOT.breath).toBe(3200);
    expect(PASSES).toEqual([-PASSING, THREAD]);
  });
});

describe("a page that is coming", () => {
  it("is the glass, or for a part of a page blocks; named once for VoiceOver, and still when it is there", () => {
    expect(loading).toContain("const drawn = shape ?? coming;");
    expect(loading).toContain("<PageGlass inView={inView} />");
    // the same glass as at the launch, at the same moment of its turn (filling-glass-model.ts)
    expect(glass).toContain("pours ? pouring.begin() : undefined");
    expect(loading).toContain("accessibilityLabel={label}");
    expect(loading).toContain("accessible\n");
    expect(skeleton).toContain("if (finished && !reduced) pulse.start();");
    expect(skeleton).toMatch(/appear\.stop\(\);\s+pulse\.stop\(\);/);
    expect(skeleton).not.toMatch(/useNativeDriver: false/);
  });

  it("stands still on a page that is not in view, and says a long wait to VoiceOver there only", () => {
    expect(loading).toContain("const inView = useIsFocused();");
    expect(loading).toContain("<Skeleton breathes={inView} shape={drawn} />");
    expect(skeleton).toContain("if (!breathes) return;");
    expect(loading).toContain("useAnnounceLongWait(label, inView);");
    expect(boot).toContain("useAnnounceLongWait(label, waiting);");
  });

  it("is the glass on a whole page, and has a shape in a part of one, in a sheet, and where a wine's picture lands", () => {
    for (const [folder, page] of [
      ["home", "home-screen"],
      ["cellar", "cellar-screen"],
      ["cellar", "history-screen"],
      ["places", "list-screen"],
      ["places", "place-screen"],
      ["mine", "read-screen"],
      ["account", "profile-screen"],
    ] as const)
      expect(source("features", folder, `${page}.tsx`), page).toMatch(
        /<Loading label=\{[^}]+\} \/>/,
      );
    expect(source("app", "wine", "[vintageId].tsx")).toContain('<LoadingAs shape="wine">');
    for (const part of ["profile-section.tsx", "sources-section.tsx"])
      expect(source("features", "cellar", part)).toMatch(
        /<Loading label=\{[^}]+\} shape="lines" \/>/,
      );
    expect(source("ui", "sheet.tsx")).toContain('<LoadingAs shape="lines">{children}</LoadingAs>');
    // being done, not fetched: the words stay, and a label being read has a scene of its own
    expect(source("features", "places", "move-screen.tsx")).toContain(
      '<Loading label={t("mobile.places.move.moving")} shape="working" />',
    );
    expect(source("features", "add", "scanner-screen.tsx")).toContain(
      'if (draft.busy === "reading") return <ReadingPhoto t={t} uri={draft.photo.uri} />;',
    );
  });
});

describe("the message pill", () => {
  it("comes on the web's spring with the overlay's shadow, and only appears under Reduce Motion", () => {
    expect(banner).toContain("useNativeDriver: true, ...springs.snap");
    expect(banner).toContain("boxShadow: shadows.overlay[scheme]");
    expect(banner).toMatch(/if \(this\.reduced\) \{\s+this\.shown\.setValue\(1\);\s+return;/);
    expect(banner).not.toMatch(/useNativeDriver: false/);
  });

  it("rises from below the screen's edge and never fades: a blur may not draw under a fading parent", () => {
    expect(banner).toMatch(/const move = reduced\s+\? \{ opacity: shown \}\s+: \{\s+transform: \[/);
    expect(banner.match(/opacity/g)).toHaveLength(1);
  });

  it("lets VoiceOver hold the pill only while it is on, and tells of an Undo when that Undo is in front", () => {
    expect(banner).toContain("useEffect(() => run.stay(screenReader), [screenReader, run]);");
    expect(banner).toContain("for (const one of toTell(queue ?? [said], told))");
  });

  it("keeps Undo a button of its own beside the words, large enough to hit", () => {
    expect(banner).toMatch(
      /<\/Pressable>\s+\{said\.action \? \(\s+<Press\s+accessibilityRole="button"/,
    );
    expect(banner).toContain("onPress={() => run.act()}");
    expect(banner).toMatch(/action: \{\s+minHeight: MIN_TOUCH,/);
  });

  it("lifts the web's cork off the web's neck, once", () => {
    const toast = web("ui", "toast.tsx");
    const neck = /export const NECK = "([^"]+)";/.exec(uncork)?.[1];
    expect(neck).toBeDefined();
    expect(toast).toContain(`d="${neck}"`);
    for (const part of ['x="7.75"', 'y="3.5"', 'width="4.5"', 'height="6"', 'rx="1.2"'])
      expect(toast).toContain(part);
    expect(uncork).toContain(
      "export const CORK = { x: 7.75, y: 3.5, width: 4.5, height: 6, radius: 1.2 } as const;",
    );
    expect(uncork).not.toMatch(/Animated\.loop|useNativeDriver: false/);
  });
});

describe("a bottle that went in", () => {
  it("settles once, stands still under Reduce Motion, and is not counted when nothing was added", () => {
    expect(done).toContain("const added = saved.replayedDifferent !== true;");
    expect(done).toContain("settle={added}");
    expect(settle).toContain("if (still || reduced) {");
    // only a bottle that settles pays for it, not every tile of the cellar's grid
    expect(source("ui", "bottle.tsx")).toContain("{settle ? <Settle>{glyph}</Settle> : glyph}");
    expect(settle).not.toMatch(/Animated\.loop|useNativeDriver: false/);
  });
});
