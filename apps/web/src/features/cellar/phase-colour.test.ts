import { describe, expect, it } from "vitest";
import { PHASE_COLOUR } from "./phase-colour";

describe("PHASE_COLOUR", () => {
  it("gives each phase the colour it had before the tones moved to the domain", () => {
    expect(PHASE_COLOUR).toEqual({
      young: "var(--young)",
      developing: "var(--ready)",
      peak: "var(--peak)",
      ready: "var(--fading)",
      past: "var(--danger)",
      unknown: "var(--ink-3)",
    });
  });
});
