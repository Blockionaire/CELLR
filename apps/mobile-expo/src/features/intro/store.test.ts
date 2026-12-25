import { beforeEach, describe, expect, it, vi } from "vitest";
import { introMarker } from "../../device/intro-marker";
import { createIntroStore, introWanted } from "./store";

/** The app's documents directory, as expo-file-system sees it; `fails` is a phone that cannot be read or written. */
const disk = vi.hoisted(() => ({ files: new Set<string>(), fails: false }));

vi.mock("expo-file-system", () => {
  class File {
    readonly uri: string;
    constructor(dir: string, name: string) {
      this.uri = `${dir}/${name}`;
    }
    get exists() {
      if (disk.fails) throw new Error("no");
      return disk.files.has(this.uri);
    }
    create() {
      if (disk.fails) throw new Error("no");
      disk.files.add(this.uri);
    }
  }
  return { File, Paths: { document: "documents" } };
});

beforeEach(() => {
  disk.files.clear();
  disk.fails = false;
});

describe("the introduction, once per installation", () => {
  it("is not seen on a new phone, and seen for good once it ended", () => {
    const first = createIntroStore(introMarker);
    const told = vi.fn();
    first.subscribe(told);
    expect(first.seen()).toBe(false);
    first.finish();
    expect(first.seen()).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    // the next launch
    expect(createIntroStore(introMarker).seen()).toBe(true);
    // the app deleted and installed again: iOS took the file with it
    disk.files.clear();
    expect(createIntroStore(introMarker).seen()).toBe(false);
  });

  it("keeps one empty file with nothing about a person", () => {
    createIntroStore(introMarker).finish();
    expect([...disk.files]).toEqual(["documents/cellr-intro-seen"]);
  });

  it("ends once: a second tap or a sign-in after it writes and tells nothing", () => {
    const write = vi.fn();
    const store = createIntroStore({ exists: () => false, write });
    const told = vi.fn();
    store.subscribe(told);
    store.finish();
    store.finish();
    expect(write).toHaveBeenCalledTimes(1);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("never stands between someone and signing in when the phone cannot say", () => {
    disk.fails = true;
    expect(createIntroStore(introMarker).seen()).toBe(true);
  });

  it("still ends when the mark cannot be written", () => {
    const store = createIntroStore(introMarker);
    expect(store.seen()).toBe(false);
    disk.fails = true;
    expect(() => store.finish()).not.toThrow();
    expect(store.seen()).toBe(true);
  });
});

describe("whether it stands before sign-in", () => {
  it("only when it is certain that nobody is signed in, and it was not seen", () => {
    expect(introWanted("signedOut", false)).toBe(true);
    expect(introWanted("signedOut", true)).toBe(false);
    // still reading the session: someone signed in never sees it pass by
    expect(introWanted("restoring", false)).toBe(false);
    expect(introWanted("signedIn", false)).toBe(false);
    // no configuration: sign-in says so
    expect(introWanted(null, false)).toBe(false);
  });
});
