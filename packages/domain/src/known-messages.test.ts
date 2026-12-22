import { describe, expect, it } from "vitest";
import { KNOWN_KEYS, KNOWN_MESSAGES, knownMessage } from "./known-messages";

// Translations and the sentences the server sends are checked where the words live:
// apps/web/src/lib/known-messages.test.ts.
describe("knownMessage", () => {
  it("knows a listed sentence exactly", () => {
    expect(knownMessage("That bottle has already been opened.")).toBe("alreadyOpened");
    expect(knownMessage("Enter 6 digits.")).toBe("sixDigits");
    expect(knownMessage("That bottle has already been opened")).toBeNull();
    expect(knownMessage("that bottle has already been opened.")).toBeNull();
  });

  it("gives two sentences that mean the same one key", () => {
    expect(knownMessage("That spot doesn't exist in this place.")).toBe("spotMissing");
    expect(knownMessage("That spot doesn't exist in this rack.")).toBe("spotMissing");
  });

  it("recognises sentences with a changing part", () => {
    expect(knownMessage("This kind of place takes 1 to 12 here.")).toBe("placeSizeLimit");
    expect(knownMessage("This kind of place holds at most 480 bottles.")).toBe(
      "placeTooManyBottles",
    );
    expect(knownMessage("Push notifications aren't configured.")).toBe("notSwitchedOn");
    expect(knownMessage("This needs one more database step.")).toBe("notReady");
  });

  it("knows nothing for a missing or unknown sentence", () => {
    expect(knownMessage(null)).toBeNull();
    expect(knownMessage(undefined)).toBeNull();
    expect(knownMessage("")).toBeNull();
    expect(knownMessage("Something nobody wrote down.")).toBeNull();
  });

  it("lists every key once, those of the patterns included", () => {
    expect(new Set(KNOWN_KEYS).size).toBe(KNOWN_KEYS.length);
    for (const key of Object.values(KNOWN_MESSAGES)) expect(KNOWN_KEYS).toContain(key);
    expect(KNOWN_KEYS).toEqual(expect.arrayContaining(["notReady", "onlyOwnerOf", "importTooBig"]));
  });
});
