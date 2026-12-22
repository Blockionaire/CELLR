import { describe, expect, it } from "vitest";
import { DRINK_PHASES } from "./drink-window";
import { PHASE_TONE, PHASE_TONES } from "./maturity";

describe("PHASE_TONE", () => {
  it("gives every phase a tone", () => {
    for (const phase of DRINK_PHASES) expect(PHASE_TONES).toContain(PHASE_TONE[phase]);
    expect(Object.keys(PHASE_TONE).sort()).toEqual([...DRINK_PHASES].sort());
  });

  it("keeps the web's colours: developing looks ready, ready looks fading", () => {
    expect(PHASE_TONE).toEqual({
      young: "young",
      developing: "ready",
      peak: "peak",
      ready: "fading",
      past: "danger",
      unknown: "muted",
    });
  });
});
