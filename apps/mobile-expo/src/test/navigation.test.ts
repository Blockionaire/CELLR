import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { inSheet, mayClose, SHEET_PAGES } from "../ui/sheet-page-model";
import { coldStart, realRouter } from "./real-router";

/**
 * WHERE "BACK" ENDS, in the app's own screens and the router's own rules (real-router.ts). The owner moved one bottle from
 * a wine's page and landed on Home, without the Undo: the move screen was the Places tab's, the wine's page lies over the
 * tabs, so the router put a second set of tabs over it, and "back" went to their first tab.
 */
const WINE = { pathname: "/wine/[vintageId]", params: { vintageId: "wine-1" } };
const MOVE = { pathname: "/places/move", params: { bottles: "b1", tell: "1" } };
const MOVE_TWO = { pathname: "/places/move", params: { bottles: "b1,b2", tell: "1" } };
const PLACE = { pathname: "/places/[id]", params: { id: "rack-1" } };
type Router = ReturnType<typeof realRouter>;

/** Every way a wine's page is opened. */
const WAYS_IN: Record<string, (r: Router) => void> = {
  "from Home": (r) => r.push(WINE),
  "from the cellar's list, grid or search, its racks sheet or 3D": (r) => {
    r.navigate("/cellar");
    r.push(WINE);
  },
  "from a place": (r) => {
    r.navigate("/places");
    r.push(PLACE);
    r.push(WINE);
  },
  "from history, over a tab that was open before": (r) => {
    r.navigate("/places");
    r.navigate("/cellar");
    r.push("/history");
    r.push(WINE);
  },
  "from the wishlist, the ratings or the insights, opened in Profile": (r) => {
    r.navigate("/profile");
    r.push("/insights");
    r.push(WINE);
  },
  "after another wine, where a merge led": (r) => {
    r.push({ pathname: "/wine/[vintageId]", params: { vintageId: "wine-0" } });
    r.replace(WINE);
  },
  "after a scan": (r) => {
    r.push("/scan");
    r.dismissTo("/cellar");
    r.push(WINE);
  },
  "from a link or a notification, as the first page": (r) => r.replace(WINE),
};

describe("a wine's page", () => {
  for (const [way, open] of Object.entries(WAYS_IN))
    it(`${way}: moving one bottle, or several, comes back to that very page`, () => {
      for (const move of [MOVE, MOVE_TWO]) {
        const r = realRouter();
        open(r);
        const before = r.stack();
        r.push(move);
        expect(r.at()).toContain("places/move");
        r.back();
        expect(r.at()).toBe("wine/[vintageId]");
        expect(r.params()).toMatchObject({ vintageId: "wine-1" });
        expect(r.stack()).toEqual(before);
      }
    });

  it("also from Where is it?, and a place opened there; a new place made while moving leads back too", () => {
    const r = realRouter();
    r.navigate("/cellar");
    r.push(WINE);
    r.push({ pathname: "/where/[vintageId]", params: { vintageId: "wine-1" } });
    for (const next of [{ pathname: "/places/move", params: { bottle: "b1" } }, PLACE]) {
      r.push(next);
      r.back();
      expect(r.at()).toBe("where/[vintageId]");
    }
    r.back();
    r.push(MOVE);
    r.push("/places/new");
    r.replace(PLACE);
    r.back();
    expect(r.at()).toBe("places/move");
    r.back();
    expect(r.at()).toBe("wine/[vintageId]");
  });
});

describe("a page that stands in a sheet", () => {
  const layout = readFileSync(join(__dirname, "..", "app", "_layout.tsx"), "utf8").replaceAll(
    "\r\n",
    "\n",
  );
  const top = (r: Router) => inSheet(r.routes(), r.routes().at(-1)?.key);

  it("is known by the pages the layout presents as one", () => {
    const modal = [...layout.matchAll(/<Stack\.Screen\s+name="([^"]+)"([^>]*?)\/>/gs)]
      .filter(([, , rest]) => rest!.includes('presentation: "modal"'))
      .map(([, name]) => name);
    expect(modal).toEqual([...SHEET_PAGES]);
    expect(layout).toMatch(
      /<SheetPage options=\{options\} routeKey=\{route\.key\}>\s*\{children\}\s*<\/SheetPage>/,
    );
  });

  it("has no Close button while the page is busy and hides its back button, as the import does", () => {
    expect(mayClose({})).toBe(true);
    expect(mayClose({ headerBackVisible: true })).toBe(true);
    expect(mayClose({ headerBackVisible: false })).toBe(false);
    const source = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
    expect(source("ui/sheet-page.tsx")).toContain("mayClose(options) ? IN_SHEET : BUSY");
    expect(source("features/import/import-screen.tsx")).toContain("headerBackVisible: !locked");
  });

  it("gets a Close button: iOS draws no back button there, and VoiceOver cannot swipe it down", () => {
    const r = realRouter();
    r.navigate("/profile");
    r.push("/consent");
    expect(top(r)).toBe(true);
    r.back();
    r.push("/scan");
    r.push("/wishlist");
    expect(top(r)).toBe(true);
    r.push("/wishlist/add");
    expect(top(r)).toBe(true);
    r.back();
    r.back();
    r.back();
    r.push("/wishlist");
    expect(top(r)).toBe(false); // over the tabs iOS's own back button is there
    expect(inSheet(r.routes(), "gone")).toBe(false);
  });
});

describe("the app opened by a link to a page over the tabs", () => {
  // what each moment of the start allows (the guards of app/_layout.tsx, in the order the screens are declared)
  const SIGNED_IN = ["(tabs)", "scan", "add", "wine/[vintageId]", "places/[id]", "wishlist/index"];

  // a link to a place waits for that, and is opened then (features/places/place-link.ts)
  it("starts on Home: who is signed in is not known yet when the link arrives, so nobody is stuck on a page", () => {
    for (const link of ["/places/rack-1", "/wine/wine-1", "/wishlist"])
      expect(coldStart(link, [["sign-in"], SIGNED_IN])).toEqual([["sign-in"], ["(tabs)"]]);
    expect(readFileSync(join(__dirname, "..", "app", "_layout.tsx"), "utf8")).toMatch(
      /<Stack\.Protected guard=\{!signedIn && !intro\}>\s+<Stack\.Screen name="sign-in"/,
    );
    // what it would be without that first moment: the page alone, with nothing to go back to
    expect(coldStart("/places/rack-1", [SIGNED_IN])).toEqual([["places/[id]"]]);
  });
});

describe("the import that onboarding opens (features/onboarding/bring-list.tsx)", () => {
  it("lies over Home: back ends there, and only then are the tabs in front, where the PIN is offered", () => {
    const r = realRouter();
    r.push("/import");
    expect(r.stack()).toEqual(["(tabs)", "import"]);
    r.back();
    expect(r.stack()).toEqual(["(tabs)"]);
    expect(r.at()).toBe("(tabs)/index");
  });
});

describe("the wishlist, opened from a scan", () => {
  it("lies over the scanner: back is the same scan", () => {
    const r = realRouter();
    r.push("/scan");
    const before = r.stack();
    r.push("/wishlist");
    expect(r.at()).toBe("wishlist/index");
    r.back();
    expect(r.at()).toBe("scan");
    expect(r.stack()).toEqual(before);
  });
});

describe("a wish's full card", () => {
  const WISH = { pathname: "/wishlist/[id]", params: { id: "wish-1" } };

  it("lies over the wishlist, and the wine in the cellar over that: back goes the same way", () => {
    const r = realRouter();
    r.navigate("/profile");
    r.push("/wishlist");
    r.push(WISH);
    expect(r.at()).toBe("wishlist/[id]");
    r.push(WINE);
    r.back();
    expect(r.at()).toBe("wishlist/[id]");
    r.back();
    expect(r.at()).toBe("wishlist/index");
  });

  it("is not taken for the page that adds a wish", () => {
    const r = realRouter();
    r.push("/wishlist/add");
    expect(r.at()).toBe("wishlist/add");
  });
});

describe("the other screens that lead to a place", () => {
  it("come back to where they were: the cellar's racks and 3D, the Places tab", () => {
    for (const next of [MOVE, PLACE, "/places/new"]) {
      const cellar = realRouter();
      cellar.navigate("/cellar");
      cellar.push(next);
      cellar.back();
      expect(cellar.at()).toBe("(tabs)/cellar/index");

      const places = realRouter();
      places.navigate("/places");
      places.push(PLACE);
      places.push(next);
      places.back();
      expect(places.at()).toBe("places/[id]");
    }
  });

  it("a fridge's zones go back to managing it, and from a bottle in the way back to the zones", () => {
    for (const start of ["/cellar", "/places"]) {
      const r = realRouter();
      r.navigate(start);
      r.push(PLACE);
      r.push({ pathname: "/places/edit", params: { id: "rack-1" } });
      r.push({ pathname: "/places/zones", params: { id: "rack-1" } });
      r.push({ pathname: "/places/move", params: { bottle: "b1" } });
      r.back();
      expect(r.at()).toBe("places/zones");
      r.back();
      expect(r.at()).toBe("places/edit");
      expect(r.stack().filter((name) => name === "(tabs)")).toHaveLength(1);
    }
  });

  it("deleting a place goes to the Places list, wherever it was opened", () => {
    for (const start of ["/cellar", "/places"]) {
      const r = realRouter();
      r.navigate(start);
      r.push(PLACE);
      r.push({ pathname: "/places/edit", params: { id: "rack-1" } });
      r.dismissTo("/places");
      expect(r.at()).toBe("(tabs)/places/index");
      expect(r.stack()).toEqual(["(tabs)"]);
    }
  });
});

describe("no page puts a second set of tabs over itself", () => {
  const FEATURES = join(__dirname, "..", "features");
  const sources = (readdirSync(FEATURES, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
    .map(
      (file) => [file.replaceAll("\\", "/"), readFileSync(join(FEATURES, file), "utf8")] as const,
    );

  it("a tab's own screens are only opened from that tab, or gone back to", () => {
    // what is pushed or navigated to and lies inside the tabs: from a page over the tabs that would be a second set
    const opened = sources.flatMap(([file, source]) =>
      [...source.matchAll(/router\.(?:push|navigate)\(\s*(?:\{\s*pathname:\s*)?"(\/[^"]*)"/g)].map(
        (m) => ({ file, href: m[1]! }),
      ),
    );
    const second = new Set(
      [...new Set(opened.map((o) => o.href))].filter((href) => {
        const r = realRouter();
        r.push(WINE);
        r.push(href.replace(/\[\w+\]/g, "x"));
        return r.stack().filter((name) => name === "(tabs)").length > 1;
      }),
    );
    expect(second).toContain("/profile/household"); // it does find them
    // Profile's own rows, Home's ways to the other tabs, and the PIN offer and a link's place, which only come over the tabs
    const own = /^(account|home|security)\/|^places\/open-place-link\.tsx$/;
    expect(opened.filter((o) => second.has(o.href) && !own.test(o.file))).toEqual([]);
  });
});
