import { beforeEach, expect, it, vi } from "vitest";
import { sheetOpened } from "../ui/open-sheets";
import { reviewDevice } from "./review-device";

const now = vi.hoisted(() => ({
  files: new Map<string, string>(),
  where: "bare",
  app: "active",
  keyboard: false,
}));

vi.mock("expo-file-system", () => {
  class File {
    readonly uri: string;
    constructor(dir: { uri: string }, name: string) {
      this.uri = `${dir.uri}/${name}`;
    }
    get exists() {
      return now.files.has(this.uri);
    }
    textSync() {
      return now.files.get(this.uri)!;
    }
    writeSync(text: string) {
      now.files.set(this.uri, text);
    }
    delete() {
      if (!now.files.delete(this.uri)) throw new Error("no such file");
    }
  }
  return { File, Paths: { cache: { uri: "caches" }, document: { uri: "documents" } } };
});
vi.mock("expo-constants", () => ({
  ExecutionEnvironment: { Bare: "bare", Standalone: "standalone", StoreClient: "storeClient" },
  default: {
    get executionEnvironment() {
      return now.where;
    },
  },
}));
vi.mock("react-native", () => ({
  AppState: {
    get currentState() {
      return now.app;
    },
  },
  Keyboard: { isVisible: () => now.keyboard },
}));

beforeEach(() => {
  now.files.clear();
  Object.assign(now, { where: "bare", app: "active", keyboard: false });
});

it("is not possible in Expo Go, and is in a build of our own", () => {
  expect(reviewDevice.possible()).toBe(true);
  now.where = "storeClient";
  expect(reviewDevice.possible()).toBe(false);
});

it("is in nobody's way: not in the background, over a sheet or with the keyboard up", () => {
  expect(reviewDevice.clear()).toBe(true);
  now.app = "inactive";
  expect(reviewDevice.clear()).toBe(false);
  now.app = "active";
  now.keyboard = true;
  expect(reviewDevice.clear()).toBe(false);
  now.keyboard = false;
  const closed = sheetOpened();
  expect(reviewDevice.clear()).toBe(false);
  closed();
  expect(reviewDevice.clear()).toBe(true);
});

it("keeps its one file with the app, and is nothing at first", () => {
  expect(reviewDevice.read()).toBeNull();
  reviewDevice.write("one");
  expect(reviewDevice.read()).toBe("one");
  expect([...now.files.keys()]).toEqual(["documents/cellr-review.json"]);
  reviewDevice.remove();
  reviewDevice.remove();
  expect(reviewDevice.read()).toBeNull();
});
