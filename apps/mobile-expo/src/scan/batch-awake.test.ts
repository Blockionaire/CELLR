import { expect, it } from "vitest";
import { createBatchStore, type Batch } from "./batch";
import { awakeWhileBusy } from "./batch-awake";
import { newItem } from "./batch-item";

const photo = { uri: "file:///1.jpg", width: 3, height: 4, thumbUri: "file:///1s.jpg" };

it("the screen stays on while photos are read or bottles added, and no moment longer", () => {
  const store = createBatchStore();
  const said: boolean[] = [];
  awakeWhileBusy(store, (on) => said.push(on));
  expect(said).toEqual([]);

  const waiting = newItem("a", 1, photo as never);
  const batch = { id: 1, items: [waiting], stop: null } as unknown as Batch;
  const show = (change: Partial<Batch>) => store.set({ ...batch, ...change });
  show({});
  show({ items: [{ ...waiting, read: "reading" }] });
  expect(said).toEqual([true]);
  show({ items: [{ ...waiting, read: "read" }] });
  expect(said).toEqual([true, false]);
  show({});
  show({ stop: { reason: "unreached" } }); // the others wait for a tap: the phone may lock
  expect(said).toEqual([true, false, true, false]);
  show({ items: [{ ...waiting, dropped: true }] });
  show({});
  expect(said).toEqual([true, false, true, false, true]);
  store.set(null);
  said.length = 0;
  // bottles go in, also while the photos not read yet wait for a tap
  show({ stop: { reason: "unreached" }, saving: true });
  expect(said).toEqual([true]);
  show({ stop: { reason: "unreached" }, saving: false });
  expect(said).toEqual([true, false]);
});
