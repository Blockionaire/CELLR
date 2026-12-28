import { describe, expect, it } from "vitest";
import { bytesOf, fakePhone } from "../test/fake-batch";
import { wholeFiles } from "./batch-disk";

/** A phone with a file on it. */
async function withFile() {
  const phone = fakePhone();
  await phone.batchFiles.write("batch", bytesOf("the old one"));
  return phone;
}
const words = (bytes: Uint8Array | null | undefined) => bytes && new TextDecoder().decode(bytes);

describe("a file that is replaced", () => {
  it("is there whole wherever the app is killed: the old one, or the new one", async () => {
    const whole = await withFile();
    const from = whole.changes;
    await whole.batchFiles.write("batch", bytesOf("the new one"));
    const steps = whole.changes - from;
    // the old one is deleted before the new one has its name: a kill there is what this is for
    expect(steps).toBe(5);
    const seen: unknown[] = [];
    for (const first of ["read", "list"] as const)
      for (let kill = 0; kill <= steps; kill += 1) {
        const phone = await withFile();
        phone.dieAfter(kill);
        await phone.batchFiles.write("batch", bytesOf("the new one")).catch(() => undefined);
        phone.restart();
        if (first === "list") {
          expect(await phone.batchFiles.list()).toEqual(["batch"]);
          expect([...phone.files.keys()]).toEqual(["batch"]); // nothing else is left
        }
        seen.push(words(await phone.batchFiles.read("batch")));
        // and it can be written again
        await phone.batchFiles.write("batch", bytesOf("a third"));
        expect([...phone.files].map(([name, bytes]) => [name, words(bytes)])).toEqual([
          ["batch", "a third"],
        ]);
      }
    const each = [...Array<string>(4).fill("the old one"), "the new one", "the new one"];
    expect(seen).toEqual([...each, ...each]);
  });

  it("that was never there is not, until it is whole", async () => {
    for (const kill of [0, 1, 2]) {
      const phone = fakePhone();
      phone.dieAfter(kill);
      await phone.batchFiles.write("a.photo", bytesOf("a photo")).catch(() => undefined);
      phone.restart();
      expect(await phone.batchFiles.read("a.photo")).toBeNull();
      expect(await phone.batchFiles.list()).toEqual([]);
      expect(phone.files.size).toBe(0);
    }
  });

  it("does not come back when it is deleted, wherever the app is killed", async () => {
    const phone = await withFile();
    // a new one was whole, and a kill kept it from its place
    phone.files.set("batch.next", bytesOf("the new one"));
    phone.dieAfter(1);
    await phone.batchFiles.delete("batch").catch(() => undefined);
    phone.restart();
    expect(words(await phone.batchFiles.read("batch"))).toBe("the old one");
    await phone.batchFiles.delete("batch");
    expect(phone.files.size).toBe(0);
  });

  it("stays when there is no room for the new one, and nothing of that is left lying about", async () => {
    const phone = await withFile();
    phone.failing.write = true;
    await expect(phone.batchFiles.write("batch", bytesOf("new"))).rejects.toThrow("disk full");
    expect([...phone.files.keys()]).toEqual(["batch"]);
    expect(words(await wholeFiles(phone.disk).read("batch"))).toBe("the old one");
  });
});
