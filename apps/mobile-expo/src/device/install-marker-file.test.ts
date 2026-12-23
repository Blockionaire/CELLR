import { beforeEach, describe, expect, it, vi } from "vitest";
import { wipeKeychainOnFreshInstall } from "../auth/install-marker";
import { cleanedMarkerFile, installMarkerFile } from "./install-marker-file";

/** The app's documents directory, as expo-file-system sees it; `createWorks` false is iOS answering no. */
const disk = vi.hoisted(() => ({ files: new Set<string>(), createWorks: true }));

vi.mock("expo-file-system", () => {
  class File {
    readonly uri: string;
    constructor(dir: { uri: string }, name: string) {
      this.uri = `${dir.uri}/${name}`;
    }
    get exists() {
      return disk.files.has(this.uri);
    }
    // Like FileSystemFile.swift: the answer of FileManager.createFile is not checked, so no error is thrown.
    create() {
      if (disk.createWorks) disk.files.add(this.uri);
    }
    delete() {
      disk.files.delete(this.uri);
    }
  }
  return { File, Paths: { document: { uri: "documents" } } };
});

beforeEach(() => {
  disk.files.clear();
  disk.createWorks = true;
});

describe("the install marker file", () => {
  it("is written, seen and removed", async () => {
    await installMarkerFile.write();
    expect(await installMarkerFile.exists()).toBe(true);
    await installMarkerFile.remove();
    expect(await installMarkerFile.exists()).toBe(false);
  });

  it("removes the file synchronously, before its promise is returned", () => {
    disk.files.add("documents/cellr-installed");
    void installMarkerFile.remove();
    expect(disk.files.size).toBe(0);
  });

  it("does not count as written when the file is not there afterwards", async () => {
    disk.createWorks = false;
    await expect(installMarkerFile.write()).rejects.toThrow("could not be written");
  });

  it("on the first install: a marker that was not created fails the fresh-install wipe, so nothing is read", async () => {
    disk.createWorks = false;
    const clearAll = vi.fn(async () => {});
    await expect(wipeKeychainOnFreshInstall(installMarkerFile, { clearAll })).rejects.toThrow(
      "could not be written",
    );
    expect(clearAll).toHaveBeenCalledTimes(1);
    expect(await installMarkerFile.exists()).toBe(false); // the next launch deletes again
  });
});

describe("the cleaned marker file", () => {
  it("is its own empty file next to the install marker", async () => {
    await cleanedMarkerFile.write();
    expect([...disk.files]).toEqual(["documents/cellr-cleaned"]);
    expect(await installMarkerFile.exists()).toBe(false);
    expect(await cleanedMarkerFile.exists()).toBe(true);
  });

  it("removes the file synchronously, before its promise is returned", () => {
    disk.files.add("documents/cellr-cleaned");
    disk.files.add("documents/cellr-installed");
    void cleanedMarkerFile.remove();
    expect([...disk.files]).toEqual(["documents/cellr-installed"]);
  });

  it("does not count as written when the file is not there afterwards", async () => {
    disk.createWorks = false;
    await expect(cleanedMarkerFile.write()).rejects.toThrow("cleaned marker could not be written");
  });
});
