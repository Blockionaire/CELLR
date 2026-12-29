import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { redirectSystemPath } from "../../app/+native-intent";
import { coldStart, realRouter } from "../../test/real-router";
import { placeLink, PlaceLink, placeOf } from "./place-link";

const source = (path: string) =>
  readFileSync(join(__dirname, "..", "..", path), "utf8").replaceAll("\r\n", "\n");

describe("which links lead to a place", () => {
  it("a path, the app's own scheme and Expo Go's", () => {
    for (const link of [
      "/places/rack-1",
      "places/rack-1",
      "org.example.app://places/rack-1",
      "org.example.app:///places/rack-1",
      "org.example.app://places/rack-1/?from=note",
      "exp://192.168.1.20:8081/--/places/rack-1",
    ])
      expect(placeOf(link), link).toBe("rack-1");
  });

  it("not the other pages under it, another page, a website or something odd", () => {
    for (const link of [
      "/",
      "",
      "/places",
      "/places/new",
      "/places/edit?id=rack-1",
      "/places/move?bottle=b1",
      "/places/zones?id=rack-1",
      "/places/rack-1/more",
      "/places/%2e%2e",
      `/places/${"x".repeat(65)}`,
      "/wine/wine-1",
      "https://example.org/places/rack-1",
      "exp://192.168.1.20:8081",
    ])
      expect(placeOf(link), link).toBeNull();
  });
});

describe("a link that starts the app", () => {
  it("starts it on Home and waits; then the place lies over the list of places, where back leads", () => {
    expect(redirectSystemPath({ path: "app.x://places/rack-1", initial: true })).toBe("/");
    // sign-in, or not known yet who is signed in; onboarding; the tabs
    const guards = [["sign-in"], ["onboarding"], ["(tabs)", "places/[id]"]];
    expect(coldStart("/", guards).at(-1)).toEqual(["(tabs)"]);
    expect(placeLink.take()).toBe("rack-1");
    expect(placeLink.take()).toBeNull();

    // what the opener does
    const r = realRouter();
    r.navigate("/places");
    r.push({ pathname: "/places/[id]", params: { id: "rack-1" } });
    expect(r.at()).toBe("places/[id]");
    expect(r.params()).toMatchObject({ id: "rack-1" });
    r.back();
    expect(r.at()).toBe("(tabs)/places/index");
    expect(r.stack()).toEqual(["(tabs)"]);
  });

  it("any other link goes its own way", () => {
    expect(redirectSystemPath({ path: "app.x://wine/wine-1", initial: true })).toBe(
      "app.x://wine/wine-1",
    );
    expect(placeLink.waiting()).toBeNull();
  });
});

describe("a link while the app is on", () => {
  it("is the router's when a page can be opened, and waits when it cannot: signed out, say", () => {
    const link = new PlaceLink();
    const opened = vi.fn();
    link.subscribe(opened);
    const gone = link.canOpen();
    expect(link.arrive("app.x://places/rack-1", false)).toBe("app.x://places/rack-1");
    expect(link.waiting()).toBeNull();
    gone();
    // "": the router is not told
    expect(link.arrive("app.x://places/rack-1", false)).toBe("");
    link.arrive("app.x://places/rack-2", false);
    expect(opened).toHaveBeenCalledTimes(2);
    expect(link.take()).toBe("rack-2");
  });
});

describe("the wiring", () => {
  it("the opener comes with a household, after the launch scene, and goes over the Places tab", () => {
    expect(source("app/_layout.tsx")).toContain(
      "{inHousehold && !covered ? <OpenPlaceLink /> : null}",
    );
    expect(source("features/places/open-place-link.tsx")).toMatch(
      /if \(!onTabs\) return;[^]*router\.navigate\("\/places"\);\s+router\.push\(\{ pathname: "\/places\/\[id\]", params: \{ id \} \}\);/,
    );
  });

  it("the router still asks about a link by that file and that name", () => {
    const build = join(__dirname, "../../../node_modules/expo-router/build");
    for (const file of ["getLinkingConfig.js", "link/linking.js"])
      expect(readFileSync(join(build, file), "utf8")).toContain("redirectSystemPath");
    expect(readFileSync(join(build, "getLinkingConfig.js"), "utf8")).toContain("native-intent");
  });

  it("a place that is not there says so, and leads to the places", () => {
    const page = source("features/places/place-screen.tsx");
    expect(page).toMatch(
      /if \(!unit\)[^]*goneTitle[^]*goneBody[^]*backToPlaces"\)\} onPress=\{router\.back\}/,
    );
    for (const [language, words] of [
      ["en", "another household"],
      ["nl", "ander huishouden"],
    ])
      expect(source(`i18n/messages/mobile/places.${language}.json`)).toContain(words);
  });
});
