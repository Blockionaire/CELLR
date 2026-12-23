import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DELETE_ACCOUNT_ROUTES } from "./routes";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "app");
const read = (path: string) => readFileSync(join(APP, path), "utf8");
const layout = read("_layout.tsx");

/** The guard expression the root layout puts around a group's screen (`<Stack.Protected guard={…}>`). */
function guardOf(screen: string): string {
  const at = layout.indexOf(`<Stack.Screen name="${screen}"`);
  expect(at, `${screen} is a screen of the root stack`).toBeGreaterThan(-1);
  const open = layout.lastIndexOf("<Stack.Protected guard={", at);
  return layout.slice(open + "<Stack.Protected guard={".length, layout.indexOf("}>", open));
}

// Screens are not rendered in these tests (vitest.config.mts): this holds the routes to the files and guards that
// make them reachable, so that every signed-in person can always get to deleting their account.
describe("deleting the account is reachable for every signed-in person", () => {
  it("from Profile, with an active household", () => {
    expect(DELETE_ACCOUNT_ROUTES.profile).toBe("/profile/delete-account");
    expect(existsSync(join(APP, "(tabs)", "profile", "delete-account.tsx"))).toBe(true);
    expect(guardOf("(tabs)")).toBe("signedIn && !needsHousehold");
  });

  it("from onboarding, with no active household (before the 18+ step, halfway, after losing the last one)", () => {
    expect(DELETE_ACCOUNT_ROUTES.onboarding).toBe("/onboarding/delete-account");
    const screen = read(join("onboarding", "delete-account.tsx"));
    expect(screen).toContain("<DeleteAccountScreen sortOut={false} />");
    expect(read(join("onboarding", "_layout.tsx"))).toContain('name="delete-account"');
    expect(guardOf("onboarding")).toBe("signedIn && needsHousehold");
  });

  it("is offered on every onboarding screen, next to signing out", () => {
    const onboarding = readFileSync(
      join(APP, "..", "features", "onboarding", "onboarding-screen.tsx"),
      "utf8",
    );
    // the steps' footer and the screen shown while `GET /me` is on its way
    expect(onboarding.split("<DeleteAccountLink t={t} />").length - 1).toBe(2);
    expect(onboarding).toContain("router.push(DELETE_ACCOUNT_ROUTES.onboarding)");
  });
});
