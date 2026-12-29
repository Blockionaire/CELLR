import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLineVoice, VOICE_AFTER_MS } from "./line-voice";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
  const said: string[] = [];
  const voice = createLineVoice((words) => said.push(words));
  return { said, voice, tabs: voice.join(), page: voice.join() };
}

describe("the offline line for VoiceOver", () => {
  it("is said once when two lines come at the same time, with the words of the page in front", () => {
    const { said, voice, tabs, page } = setup();
    voice.words(page, "Saved page");
    voice.words(tabs, "Saved copy");
    vi.advanceTimersByTime(VOICE_AFTER_MS * 4);
    expect(said).toEqual(["Saved page"]);
  });

  it("is said once when its words change in the first moments, and not again when they change later", () => {
    const { said, voice, tabs, page } = setup();
    voice.words(tabs, "You're offline");
    vi.advanceTimersByTime(100);
    voice.words(tabs, "Saved copy");
    vi.advanceTimersByTime(VOICE_AFTER_MS);
    voice.words(page, "Saved page");
    voice.words(page, null);
    vi.advanceTimersByTime(VOICE_AFTER_MS * 4);
    expect(said).toEqual(["Saved copy"]);
  });

  it("is not said when it was gone again at once, and is said anew the next time", () => {
    const { said, voice, tabs } = setup();
    voice.words(tabs, "You're offline");
    vi.advanceTimersByTime(100);
    voice.words(tabs, null);
    vi.advanceTimersByTime(VOICE_AFTER_MS * 2);
    expect(said).toEqual([]);
    for (let i = 0; i < 2; i++) {
      voice.words(tabs, "You're offline");
      vi.advanceTimersByTime(VOICE_AFTER_MS);
      voice.words(tabs, null);
      vi.advanceTimersByTime(VOICE_AFTER_MS);
    }
    expect(said).toEqual(["You're offline", "You're offline"]);
  });

  it("a page that takes another one's place is not a new time", () => {
    const { said, voice, page } = setup();
    voice.words(page, "Saved page");
    vi.advanceTimersByTime(VOICE_AFTER_MS);
    voice.words(page, null);
    voice.words(voice.join(), "Another saved page");
    vi.advanceTimersByTime(VOICE_AFTER_MS * 4);
    expect(said).toEqual(["Saved page"]);
  });
});
