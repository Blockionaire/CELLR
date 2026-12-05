import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import nl from "../../messages/nl.json";
import { limitMessage, resumeClock } from "./limit-message";

/** A tiny stand-in for next-intl: looks the key up and fills in {placeholders}. */
const words =
  (messages: unknown) =>
  (key: string, values: Record<string, string | number> = {}): string => {
    const text = key
      .split(".")
      .reduce<unknown>((m, k) => (m as Record<string, unknown>)[k], messages);
    if (typeof text !== "string") throw new Error(`missing ${key}`);
    return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k]));
  };

const at = Date.UTC(2026, 11, 4, 12, 0, 0);
const limit = { name: "scans", max: 200, windowSeconds: 3600, retryAfterSeconds: 15 * 60 };

describe("the message when a limit is reached", () => {
  it("names the limit, its size and the time the person can go on, and says nothing is lost", () => {
    const text = limitMessage(limit, words(nl), "nl-NL", at);
    expect(text).toContain("200 etiketherkenningen");
    expect(text).toContain(resumeClock(at + 15 * 60 * 1000, "nl-NL"));
    expect(text).toContain("bewaard");
  });

  it("speaks of photos for the upload limit, in English too", () => {
    const text = limitMessage({ ...limit, name: "uploads", max: 500 }, words(en), "en-GB", at);
    expect(text).toContain("500 photos");
    expect(text).toContain(resumeClock(at + 15 * 60 * 1000, "en-GB"));
  });

  it("says 'within the hour' when the time is unknown, and 'requests' for any other limit", () => {
    const text = limitMessage(
      { ...limit, name: "export", retryAfterSeconds: null },
      words(nl),
      "nl",
      at,
    );
    expect(text).toContain("verzoeken");
    expect(text).toContain("Binnen een uur");
  });

  it("has every word in both languages", () => {
    for (const messages of [nl, en])
      for (const name of ["scans", "uploads", "insights", "anything"])
        expect(() => limitMessage({ ...limit, name }, words(messages), "nl", at)).not.toThrow();
  });
});
