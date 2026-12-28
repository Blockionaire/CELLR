import { describe, expect, it } from "vitest";
import { fakeCopyFiles, nodeCipher } from "../test/fake-copy";
import { fakeStorage } from "../test/fakes";
import { createCopyVault, savedCopyKey } from "./vault";

const KEY = savedCopyKey("staging");
const OWNER = { userId: "user-a", householdId: "house-a" };
const TEXT = '{"wine":"Château Été"}';
const COPY = new TextEncoder().encode(TEXT);
const always = () => true;

function setup() {
  const storage = fakeStorage();
  const { disk, files } = fakeCopyFiles();
  const vault = createCopyVault({ storage, key: KEY, files, cipher: nodeCipher });
  return { storage, disk, vault };
}

describe("where the copy lies", () => {
  it("is unreadable on disk, and comes back whole for its person", async () => {
    const { storage, disk, vault } = setup();
    await vault.write(OWNER, COPY, always);
    expect(new TextDecoder().decode(disk.bytes!)).not.toContain("wine");
    expect(storage.items.get(KEY)).not.toContain("Château");
    expect(await vault.owner()).toEqual({ ...OWNER, tooLarge: false });
    expect(await vault.read("user-a")).toEqual({
      householdId: "house-a",
      text: TEXT,
      bytes: COPY.length,
    });
  });

  it("is deleted, key and file, when someone else asks for it", async () => {
    const { storage, disk, vault } = setup();
    await vault.write(OWNER, COPY, always);
    expect(await vault.read("user-b")).toBeNull();
    expect([storage.items.size, disk.bytes]).toEqual([0, null]);
  });

  it("is deleted when it was damaged, and when its key is gone", async () => {
    const damaged = setup();
    await damaged.vault.write(OWNER, COPY, always);
    damaged.disk.bytes![20]! ^= 1;
    expect(await damaged.vault.read("user-a")).toBeNull();
    expect([damaged.storage.items.size, damaged.disk.bytes]).toEqual([0, null]);

    const keyless = setup();
    await keyless.vault.write(OWNER, COPY, always);
    keyless.storage.items.clear();
    expect(await keyless.vault.read("user-a")).toBeNull();
    expect(keyless.disk.bytes).toBeNull();
  });

  it("stays when the Keychain or the disk does not answer: that says nothing about it", async () => {
    const { storage, disk, vault } = setup();
    await vault.write(OWNER, COPY, always);
    storage.failing.get = true;
    await expect(vault.read("user-a")).rejects.toThrow();
    await expect(vault.write(OWNER, new Uint8Array(3), always)).rejects.toThrow();
    storage.failing.get = false;
    disk.failing.read = true;
    await expect(vault.read("user-a")).rejects.toThrow();
    disk.failing.read = false;
    expect((await vault.read("user-a"))?.text).toBe(TEXT);
  });

  it("gets a new key for another household, and keeps it for the same one", async () => {
    const { storage, vault } = setup();
    await vault.write(OWNER, COPY, always);
    const first = storage.items.get(KEY);
    await vault.write(OWNER, COPY, always);
    expect(storage.items.get(KEY)).toBe(first);
    await vault.write({ ...OWNER, householdId: "house-b" }, COPY, always);
    expect(JSON.parse(storage.items.get(KEY)!).key).not.toBe(JSON.parse(first!).key);
  });

  it("remembers that a cellar is too large for a copy: the old one goes, whose it is stays known, and it can fit again", async () => {
    const { storage, disk, vault } = setup();
    await vault.write(OWNER, COPY, always);
    await vault.write(OWNER, null, always);
    expect(disk.bytes).toBeNull();
    expect(await vault.owner()).toEqual({ ...OWNER, tooLarge: true });
    expect(await vault.read("user-a")).toBeNull();
    expect(storage.items.size).toBe(1);
    await vault.write(OWNER, COPY, always);
    expect(await vault.owner()).toEqual({ ...OWNER, tooLarge: false });
    expect((await vault.read("user-a"))?.text).toBe(TEXT);
  });

  it("writes nothing once it is not theirs any more", async () => {
    const { disk, vault } = setup();
    await vault.write(OWNER, COPY, () => false);
    expect(disk.bytes).toBeNull();
  });

  it("goes with its key first, tries both, and says so when either stays", async () => {
    const { storage, disk, vault } = setup();
    await vault.write(OWNER, COPY, always);
    storage.failing.delete = true;
    await expect(vault.delete()).rejects.toThrow("keychain delete failed");
    expect(disk.bytes).toBeNull();
    storage.failing.delete = false;
    await vault.write(OWNER, COPY, always);
    disk.failing.delete = true;
    await expect(vault.delete()).rejects.toThrow("disk delete failed");
    expect(storage.items.size).toBe(0);
  });

  it("keeps the other parts for the same person and household only, each under its own name", async () => {
    const { disk, vault } = setup();
    await vault.write(OWNER, COPY, always);
    await vault.writePart(OWNER, "pages-1", new Uint8Array([1, 2]), always);
    await vault.writePart(OWNER, "pages-2", new Uint8Array([3]), () => false);
    expect(await vault.readPart(OWNER, "pages-1")).toEqual(new Uint8Array([1, 2]));
    expect(await vault.readPart(OWNER, "pages-2")).toBeNull();
    expect(await vault.readPart({ ...OWNER, householdId: "house-b" }, "pages-1")).toBeNull();
    // one put in the place of another cannot be opened
    disk.files.set("pages-2", disk.files.get("pages-1")!);
    expect(await vault.readPart(OWNER, "pages-2")).toBeNull();
    await vault.keepOnly(["pages-1"]);
    expect([...disk.files.keys()]).toEqual(["list", "pages-1"]);
  });

  it("no part outlives the list: not another household, not a list that is gone, not one too large", async () => {
    const start = async () => {
      const all = setup();
      await all.vault.write(OWNER, COPY, always);
      await all.vault.writePart(OWNER, "pages-1", COPY, always);
      return all;
    };
    const switched = await start();
    await switched.vault.writePart({ ...OWNER, householdId: "house-b" }, "index", COPY, always);
    expect([...switched.disk.files.keys()]).toEqual(["index"]);

    const listless = await start();
    listless.disk.files.delete("list");
    expect(await listless.vault.read("user-a")).toBeNull();
    expect(listless.disk.files.size).toBe(0);

    const large = await start();
    await large.vault.write(OWNER, null, always);
    expect(large.disk.files.size).toBe(0);

    const deleted = await start();
    await deleted.vault.delete();
    expect(deleted.disk.files.size).toBe(0);
  });
});
