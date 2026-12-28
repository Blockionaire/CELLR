import { describe, expect, it } from "vitest";
import { fakeCopyFile, nodeCipher } from "../test/fake-copy";
import { fakeStorage } from "../test/fakes";
import { createCopyVault, savedCopyKey } from "./vault";

const KEY = savedCopyKey("staging");
const OWNER = { userId: "user-a", householdId: "house-a" };
const TEXT = '{"wine":"Château Été"}';
const COPY = new TextEncoder().encode(TEXT);
const always = () => true;

function setup() {
  const storage = fakeStorage();
  const { disk, file } = fakeCopyFile();
  return { storage, disk, vault: createCopyVault({ storage, key: KEY, file, cipher: nodeCipher }) };
}

describe("where the copy lies", () => {
  it("is unreadable on disk, and comes back whole for its person", async () => {
    const { storage, disk, vault } = setup();
    await vault.write(OWNER, COPY, always);
    expect(new TextDecoder().decode(disk.bytes!)).not.toContain("wine");
    expect(storage.items.get(KEY)).not.toContain("Château");
    expect(await vault.owner()).toEqual({ ...OWNER, tooLarge: false });
    expect(await vault.read("user-a")).toEqual({ householdId: "house-a", text: TEXT });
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
});
