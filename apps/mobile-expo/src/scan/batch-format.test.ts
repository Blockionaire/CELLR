import type { AddBottlesResult, WineSummary } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { ApiError } from "../api/client";
import { photoItem, reading } from "../test/fake-batch";
import {
  filesOf,
  headOf,
  headText,
  itemText,
  NEWER,
  readHead,
  readItem,
  type KeptPicture,
} from "./batch-format";
import type { Batch, BatchItem } from "./batch-item";
import { BY_HAND, isByHand, photoIdOf } from "./by-hand";
import type { WineChoice } from "./store";

const WINE: WineSummary = {
  id: "wine-1",
  producer: "Château Alpha",
  name: "Réserve",
  type: "red",
  countryCode: "FR",
  region: "Médoc",
};
const SENT = {
  wineId: "wine-1",
  year: 2019,
  quantity: 6,
  priceCents: 1250,
  purchasedAt: "2026-12-01",
  locationId: "rack-1",
  slot: { row: 2, col: 3 },
};
const SAVED: AddBottlesResult = {
  wine: WINE,
  vintageId: "vintage-1",
  year: 2019,
  bottleIds: ["bottle-1"],
  placed: 1,
  unplaced: 0,
  placeLabel: "Rack",
};
const PICTURE: KeptPicture = { file: "k.full", width: 1200, height: 1600, small: "k.small" };

/** Written and read again, with whatever a later app put in the record in between. */
function again(item: BatchItem, change: (raw: Record<string, unknown>) => void = () => {}) {
  const raw = JSON.parse(itemText(item, PICTURE)) as Record<string, unknown>;
  change(raw);
  const read = readItem(JSON.stringify(raw));
  if (read === null || read === NEWER) throw new Error("not read");
  return { ...read, item: read.value.item };
}

/** Everything decided: what a person can have done with a photo before it is added. */
const decided = photoItem("k", 3, {
  sentIn: "session-1",
  lostAt: 5,
  read: "read",
  result: reading("image-1", "Réserve"),
  choice: { kind: "existing", wine: WINE },
  fields: {
    producer: "Château Alpha",
    name: "Réserve",
    type: "red",
    countryCode: "FR",
    region: "Médoc",
    appellation: "Pauillac",
    grapes: "Merlot, Shiraz",
  },
  record: {
    id: "11111111-1111-4111-8111-111111111111",
    before: { region: "", type: null },
  },
  year: 2019,
  vintageSet: true,
  quantity: 6,
  priceCents: 1250,
  purchasedAt: "2026-12-01",
  place: { kind: "spot", locationId: "rack-1", label: "Rack", row: 2, col: 3 },
  confirmed: true,
  createdWine: WINE,
  mergedInto: "j",
});

describe("a photo's record", () => {
  it("one filled in by hand comes back as that: no photo goes along with its bottles", () => {
    const { value } = again({ ...decided, result: BY_HAND });
    expect(isByHand(value.item.result)).toBe(true);
    expect(photoIdOf(value.item.result)).toBeNull();
    expect(photoIdOf(decided.result)).toBe("image-1");
  });

  it("brings back everything the person decided and the server answered; its pictures are named apart", () => {
    const { value, extra } = again(decided);
    expect(value.item).toEqual({ ...decided, photo: null, thumbUri: null });
    expect(value.picture).toEqual(PICTURE);
    expect(extra).toEqual({});
    for (const place of [
      { kind: "auto" },
      { kind: "none" },
      { kind: "unit", locationId: "rack-1", label: "Rack" },
    ] as const)
      expect(again({ ...decided, place }).item.place).toEqual(place);
    const written: WineChoice = {
      kind: "new",
      wine: { ...decided.fields, type: "red", grapes: ["Merlot", "Syrah"] },
    };
    expect(again({ ...decided, choice: written, editingNew: true }).item).toMatchObject({
      choice: written,
      editingNew: true,
    });
  });

  it("brings back what was added, where its bottles went since, and why something failed", () => {
    const refused = new ApiError(
      "CONFLICT",
      "That spot was just taken. Pick another.",
      false,
      null,
      409,
    );
    const { item } = again({
      ...decided,
      saved: SAVED,
      sent: SENT,
      saveAttempts: 2,
      saveError: refused,
      readError: new TypeError("anything"),
      moves: {
        "bottle-1": { status: "placed", spot: { locationId: "rack-1", row: 1, col: 1 } },
        "bottle-2": { status: "failed", spot: null, error: refused },
        "bottle-3": { status: "moving", spot: null },
      },
    });
    expect(item).toMatchObject({ saved: SAVED, sent: SENT, saveAttempts: 2, mayHaveSaved: false });
    expect(item.saveError).toEqual(refused);
    expect(item.readError).toBeInstanceOf(Error);
    // one on its way says nothing: the places, read again, do
    expect(Object.keys(item.moves)).toEqual(["bottle-1", "bottle-2"]);
  });

  it("says that an add that was on its way may have gone through, and with what", () => {
    expect(again({ ...decided, saving: true, sent: SENT }).item).toMatchObject({
      saving: false,
      mayHaveSaved: true,
      sent: SENT,
    });
    // still making its wine: nothing was sent
    expect(again({ ...decided, saving: true, sent: null }).item.mayHaveSaved).toBe(false);
  });

  it("says that it was being read, never that it waits", () => {
    expect(again({ ...decided, read: "reading", result: null }).item.read).toBe("reading");
  });

  it("keeps what a later app added to it, and writes it again", () => {
    const checks = { name: { state: "warned", keptByPerson: true } };
    const back = { side: "back", file: "k.back", small: null, width: 10, height: 20 };
    const first = again(decided, (raw) => {
      raw.checks = checks;
      Object.assign(raw, { constructor: "also only a name" });
      (raw.photos as unknown[]).push(back);
      (raw.fields as Record<string, unknown>).village = ["Alpha"];
      (raw.result as Record<string, unknown>).appellation = { name: "Médoc" };
    });
    expect(filesOf(first)).toEqual(["k.full", "k.small", "k.back"]);
    const text = itemText({ ...first.item, quantity: 2 }, PICTURE, first.extra);
    const raw = JSON.parse(text) as Record<string, unknown>;
    expect(raw).toMatchObject({
      quantity: 2,
      checks,
      constructor: "also only a name",
      photos: [{ side: "front", ...PICTURE }, back],
      fields: { village: ["Alpha"] },
      result: { appellation: { name: "Médoc" }, facts: { grapes: ["Merlot"] } },
    });
    // and once more, the same
    const second = readItem(text);
    expect(second).toMatchObject({ extra: first.extra });
  });

  it("keeps it also inside the place, what was sent, where its bottles went and why the batch stopped", () => {
    const spot = { locationId: "rack-1", row: 1, col: 1, depth: 2 };
    const later = {
      place: { ...decided.place, shelfLight: true },
      sent: { ...SENT, giftFrom: "Ann", slot: { ...SENT.slot, depth: 1 } },
      moves: {
        "bottle-1": { status: "placed", spot, by: "Ann" },
        "bottle-2": { status: "failed", spot: null, error: null, tries: 3 },
      },
    };
    const first = again(decided, (raw) => void Object.assign(raw, later));
    expect(first.item.sent).toEqual(later.sent);
    const text = itemText({ ...first.item, quantity: 2 }, PICTURE, first.extra);
    expect(JSON.parse(text)).toMatchObject({ ...later, quantity: 2 });
    for (const place of [
      { kind: "none" },
      { kind: "auto" },
      { kind: "unit", locationId: "r", label: "R" },
    ])
      expect(again(decided, (raw) => void (raw.place = { ...place, why: "x" })).item.place).toEqual(
        {
          ...place,
          why: "x",
        },
      );
    for (const known of [
      { reason: "limit", until: null },
      { reason: "budget", share: "day", since: 5 },
      { reason: "consent" },
    ]) {
      const stop = { ...known, plan: "free" };
      const head = readHead(JSON.stringify({ v: 1, touchedAt: 1, stop }));
      if (head === null || head === NEWER) throw new Error("not read");
      expect(JSON.parse(headText(head.value, head.extra))).toMatchObject({ stop });
    }
  });

  it("whose answer is not one this version works with is asked for again, and nothing else of it is lost", () => {
    // as an older app kept it, before the server's answer always had this
    const older = (change: (result: Record<string, unknown>) => void) =>
      again(decided, (raw) => change(raw.result as Record<string, unknown>)).item;
    const asked = { read: "lost", result: null, sentIn: "session-1", quantity: 6, sent: null };
    for (const name of ["matches", "facts", "reason", "labelCorners", "outcome"])
      expect(older((result) => void delete result[name])).toMatchObject(asked);
    expect(
      older((result) => void delete (result.facts as Record<string, unknown>).confidence),
    ).toMatchObject(asked);
    expect(
      older((result) => void (result.matches = [{ wine: { id: "w" }, score: 1 }])),
    ).toMatchObject(asked);
    // what is new and optional is simply not there
    expect(older((result) => void delete result.remembered)).toMatchObject({ read: "read" });
    // a wine or an add that does not fit: chosen again, asked again with its own key
    const { region: _, ...short } = WINE;
    expect(
      again(decided, (raw) => void (raw.choice = { kind: "existing", wine: short })).item,
    ).toMatchObject({ choice: null, confirmed: false });
    expect(
      again({ ...decided, sent: SENT }, (raw) => void (raw.saved = { ...SAVED, wine: short })).item,
    ).toMatchObject({ saved: null, mayHaveSaved: true, sent: SENT });
  });

  it("that was not read keeps whose AI limit it was, and one we have no words for is everybody's", () => {
    const unread = {
      ...reading("image-1", "Réserve"),
      outcome: "unread",
      reason: "budget",
    } as const;
    for (const share of ["day", "month"] as const)
      expect(again({ ...decided, result: { ...unread, share } }).item).toMatchObject({
        read: "read",
        result: { reason: "budget", share },
      });
    expect(again({ ...decided, result: unread }).item.result).toEqual(unread);
    for (const share of ["week", null, 3, "toString"]) {
      const { item } = again(decided, (raw) => void (raw.result = { ...unread, share }));
      expect(item).toMatchObject({ read: "read", result: { reason: "budget" } });
      expect(item.result).not.toHaveProperty("share");
    }
  });

  it("of a newer version is not read at all", () => {
    expect(readItem(JSON.stringify({ v: 2, key: "k", n: 1 }))).toBe(NEWER);
    expect(readHead(JSON.stringify({ v: 2 }))).toBe(NEWER);
  });

  it("that is none is none", () => {
    for (const text of [
      "",
      "[]",
      "null",
      "{}",
      '{"v":1}',
      '{"v":"1","key":"k","n":1}',
      '{"v":1,"key":"k"}',
    ])
      expect(readItem(text)).toBeNull();
  });

  it("with a value that cannot be right is looked at again before it is added", () => {
    const with_ = (change: Record<string, unknown>) =>
      again(decided, (raw) => void Object.assign(raw, change)).item;
    for (const change of [{ quantity: 99 }, { quantity: "6" }, { priceCents: -1 }, { year: 12 }])
      expect(with_(change)).toMatchObject({ confirmed: false, vintageSet: false });
    expect(with_({ choice: { kind: "existing", wine: {} } })).toMatchObject({
      choice: null,
      confirmed: false,
    });
    expect(with_({ place: { kind: "shelf" } }).place).toEqual({ kind: "auto" });
    expect(with_({ fields: { name: 4, type: "blue", region: "Médoc" } }).fields).toEqual({
      producer: "",
      name: "",
      type: null,
      countryCode: "",
      region: "Médoc",
      appellation: "",
      grapes: "",
    });
    // an external source's record: what it filled in is kept only where it can be, and nothing else is credited to it
    expect(with_({ record: "a-record" }).record).toBeNull();
    expect(with_({ record: { before: {} } }).record).toBeNull();
    expect(with_({ record: { id: "r", before: "region" } }).record).toEqual({
      id: "r",
      before: {},
    });
    expect(
      with_({ record: { id: "r", before: { region: "", name: 4, type: "blue", year: 1 } } }).record,
    ).toEqual({ id: "r", before: { region: "" } });
    // what was added cannot be read: perhaps added, so only ever sent with its own key
    expect(with_({ saved: { bottleIds: 3 } })).toMatchObject({ saved: null, mayHaveSaved: true });
    // read, and its answer cannot be: asked again for free, never simply read a second time
    expect(with_({ result: { image: null } }).read).toBe("lost");
    expect(with_({ read: "somehow", result: null }).read).toBe("lost");
  });
});

describe("the batch's record", () => {
  const batch: Batch = {
    id: 4,
    userId: "user-a",
    householdId: "house-a",
    sessionId: "session-1",
    counter: 7,
    limit: 20,
    stop: { reason: "limit", until: 99 },
    kept: true,
    saving: false,
    preparing: 0,
    items: [
      photoItem("a", 1, { quantity: 6 }),
      photoItem("b", 2, { saved: SAVED }),
      photoItem("c", 3, { dropped: true }),
      photoItem("d", 4, { mayHaveSaved: true, sent: SENT, quantity: 1 }),
    ],
  };

  it("counts what is still to do: 6 bottles of one photo and 6 perhaps added", () => {
    expect(headOf(batch, 20)).toEqual({
      touchedAt: 20,
      sessionId: "session-1",
      counter: 7,
      limit: 20,
      stop: { reason: "limit", until: 99 },
      photos: 2,
      bottles: 12,
    });
  });

  it("comes back as it was, with whatever a later app added", () => {
    for (const sessionId of ["session-1", null, undefined]) {
      const head = { ...headOf(batch, 20), sessionId };
      expect(readHead(headText(head, { sessions: ["s-0"] }))).toEqual({
        value: head,
        extra: { sessions: ["s-0"] },
      });
    }
    for (const stop of [
      null,
      { reason: "budget", share: "day", since: 7 },
      { reason: "budget", share: "month", since: 8 },
      { reason: "budget", share: null, since: null },
      { reason: "consent" },
      { reason: "storage" },
      { reason: "unreached" },
    ] as const)
      expect(readHead(headText({ ...headOf(batch, 2), stop }))).toMatchObject({
        value: { stop },
      });
    // whose limit it was is not said, or in a word we do not know: everybody's
    for (const share of [undefined, "week", 3, "toString"])
      expect(
        readHead(JSON.stringify({ v: 1, touchedAt: 1, stop: { reason: "budget", share } })),
      ).toMatchObject({ value: { stop: { reason: "budget", share: null, since: null } } });
    // without its time nobody knows how old it is
    expect(readHead('{"v":1,"counter":1}')).toBeNull();
  });
});
