import { describe, expect, it, vi } from "vitest";
import { DomainError } from "@cellr/domain";
import { createWaitingRoom, MAX_WAITERS } from "./waiters";

vi.mock("server-only", () => ({}));

const key = { householdId: "h1", vintageId: "v1", kind: "value" as const };

describe("waiting for an answer another request pays for", () => {
  it("has a few places per answer, and a place given back can be taken again", () => {
    const room = createWaitingRoom();
    const waiters = Array.from({ length: MAX_WAITERS }, () => room.enter(key));
    expect(waiters.every((w) => w !== null)).toBe(true);
    expect(room.enter(key)).toBeNull();
    waiters[0]!.leave();
    waiters[0]!.leave(); // twice is once
    expect(room.enter(key)).not.toBeNull();
    expect(room.enter(key)).toBeNull();
  });

  it("another wine, household or kind has places of its own", () => {
    const room = createWaitingRoom(1);
    room.enter(key);
    expect(room.enter({ ...key, vintageId: "v2" })).not.toBeNull();
    expect(room.enter({ ...key, householdId: "h2" })).not.toBeNull();
    expect(room.enter({ ...key, kind: "profile" })).not.toBeNull();
  });

  it("tells how it ended to who waits now, and to nobody who comes later", () => {
    const room = createWaitingRoom();
    const early = room.enter(key)!;
    const elsewhere = room.enter({ ...key, vintageId: "v2" })!;
    const ended = new DomainError("NOT_FOUND");
    room.tell(key, ended);
    expect(early.outcome).toBe(ended);
    expect(elsewhere.outcome).toBeNull();
    expect(room.enter(key)!.outcome).toBeNull();
  });

  it("keeps nothing once everyone has left", () => {
    const room = createWaitingRoom();
    const waiters = [room.enter(key)!, room.enter(key)!, room.enter({ ...key, kind: "profile" })!];
    expect(room.size).toBe(2);
    for (const w of waiters) w.leave();
    expect(room.size).toBe(0);
    room.tell(key, new DomainError("NOT_FOUND"));
    expect(room.size).toBe(0);
  });
});
