import {
  SubmitFeedbackSchema,
  type FriendsView,
  type FriendTaste,
  type PersonCard,
  type SharingView,
} from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import {
  avatarColours,
  drawnRacks,
  findQuery,
  firstShared,
  handleFrom,
  initialOf,
  noLongerFriends,
  oklch,
  rackUnit,
  regionBars,
  relationIn,
  relationNow,
  reportFeedback,
  reportLines,
  REPORT_WORDS_MAX,
  typeBars,
  editConflicts,
  editSetting,
  leaveFriend,
  settleConflict,
  withEdits,
} from "./model";

const person = (userId: string, handle: string | null = userId): PersonCard => ({
  userId,
  handle,
  displayName: null,
  friendCode: null,
});
const entry = (
  userId: string,
  status: "pending" | "accepted",
  direction: "incoming" | "outgoing",
) => ({
  ...person(userId),
  friendshipId: `f-${userId}`,
  status,
  direction,
  since: "2026-12-01T00:00:00Z",
});
const view: FriendsView = {
  ready: true,
  me: { handle: "me", friendCode: "ABCD2345" },
  friends: [entry("ann", "accepted", "incoming")],
  incoming: [entry("ben", "pending", "incoming")],
  outgoing: [entry("cas", "pending", "outgoing")],
};

describe("finding someone", () => {
  it("asks the server only with something it accepts", () => {
    expect(findQuery("  @ann ")).toBe("@ann");
    expect(findQuery("ab")).toBeNull();
    expect(findQuery("   ")).toBeNull();
  });

  it("saves an account name as the server keeps it", () => {
    expect(handleFrom(" @Wine.Lover ")).toBe("wine.lover");
    for (const wrong of ["ab", "_ann", "a..b", "ann smith", ""])
      expect(handleFrom(wrong)).toBeNull();
  });

  it("knows what someone is to me from the lists", () => {
    expect(["ann", "ben", "cas", "dee"].map((id) => relationIn(view, id))).toEqual([
      "friends",
      "incoming",
      "requested",
      "none",
    ]);
  });

  it("believes the search until the lists are newer", () => {
    const found = { person: { ...person("cas"), relation: "none" as const }, at: 100 };
    expect(relationNow(found, view, 50)).toBe("none");
    expect(relationNow(found, view, 150)).toBe("requested");
  });
});

describe("a friend's page", () => {
  it("opens on the first part they share", () => {
    expect(firstShared({ taste: false, ratings: true, cellar: true })).toBe("ratings");
    expect(firstShared({ taste: false, ratings: false, cellar: false })).toBeNull();
  });

  it("is over when the server no longer finds it, not when it could not be reached", () => {
    expect(noLongerFriends(new ApiError("NOT_FOUND", "", false))).toBe(true);
    expect(noLongerFriends(new ApiError("FORBIDDEN", "", false))).toBe(true);
    expect(noLongerFriends(new ApiError("NETWORK", "", true))).toBe(false);
    expect(noLongerFriends(null)).toBe(false);
  });

  it("goes back to where it was opened from, or to the friends screen when it was opened by its address", () => {
    const router = (canGoBack: boolean) => ({
      canGoBack: () => canGoBack,
      back: vi.fn(),
      replace: vi.fn(),
    });
    const fromList = router(true);
    leaveFriend(fromList);
    expect(fromList.back).toHaveBeenCalledTimes(1);
    expect(fromList.replace).not.toHaveBeenCalled();
    const byAddress = router(false);
    leaveFriend(byAddress);
    expect(byAddress.back).not.toHaveBeenCalled();
    expect(byAddress.replace).toHaveBeenCalledWith("/friends");
  });

  it("draws their places on the app's own map, with nothing that leads to a bottle of mine", () => {
    const rack = {
      label: "Hall",
      kind: "something new",
      rows: 2,
      cols: 3,
      bottles: [{ row: 1, col: 2, type: "red" as const, producer: "P", wine: "W", year: 2019 }],
    };
    expect(drawnRacks([rack, { ...rack, rows: 0 }])).toEqual([rack]);
    const unit = rackUnit(rack);
    expect(unit).toMatchObject({ kind: "other", capacity: 6, used: 1, free: 5 });
    expect(unit.bottles[0]).toMatchObject({ row: 1, col: 2, vintageId: "", wineName: "W" });
  });

  it("measures the bars: kinds against the most drunk, regions out of five stars", () => {
    const taste: FriendTaste = {
      tastings: 6,
      average: 4,
      byType: [
        { type: "red", count: 4, average: 4 },
        { type: "white", count: 2, average: 4 },
      ],
      regions: [
        { region: "Jura", count: 1, average: 4.5 },
        { region: "Baden", count: 1, average: null },
      ],
      words: [],
      structure: null,
      favourites: [],
    };
    expect(typeBars(taste, (type) => type.toUpperCase())).toEqual([
      { key: "red", label: "RED", share: 1, value: "4" },
      { key: "white", label: "WHITE", share: 0.5, value: "2" },
    ]);
    expect(regionBars(taste, String)).toEqual([
      { key: "Jura", label: "Jura", share: 0.9, value: "4.5" },
      { key: "Baden", label: "Baden", share: 0, value: "–" },
    ]);
  });
});

describe("what I share", () => {
  const sharing: SharingView = {
    modes: { ratings: "friends", taste: "friends", cellar: "none" },
    picks: { ratings: [], taste: [], cellar: ["ann"] },
  };

  const chosen = (...picks: string[]) => ({ mode: "chosen" as const, picks });
  const now = (cellar: SharingView["modes"]["cellar"], ...picks: string[]): SharingView => ({
    modes: { ...sharing.modes, cellar },
    picks: { ...sharing.picks, cellar: picks },
  });

  it("changes one part and leaves the others and the original alone", () => {
    const next = withEdits(sharing, editSetting({}, sharing, "cellar", chosen("ann", "ben")));
    expect(next.modes).toEqual({ ratings: "friends", taste: "friends", cellar: "chosen" });
    expect(next.picks.cellar).toEqual(["ann", "ben"]);
    expect(sharing.modes.cellar).toBe("none");
    expect(sharing.picks.cellar).toEqual(["ann"]);
  });

  it("changed back to what it was is no change", () => {
    const edits = editSetting({}, sharing, "cellar", chosen("ben"));
    expect(editSetting(edits, sharing, "cellar", { mode: "none", picks: [] })).toEqual({});
  });

  it("is in conflict only when it changed there to something else than my choice", () => {
    const edits = editSetting({}, sharing, "cellar", chosen("ann", "ben"));
    expect(editConflicts(edits, sharing)).toEqual([]);
    expect(editConflicts(edits, now("chosen", "ben", "ann"))).toEqual([]); // the same choice, in another order
    expect(editConflicts(edits, now("friends"))).toEqual(["cellar"]);
    expect(settleConflict(edits, now("friends"), "cellar", "now")).toEqual({});
    const mine = settleConflict(edits, now("friends"), "cellar", "mine");
    expect(editConflicts(mine, now("friends"))).toEqual([]);
    expect(withEdits(now("friends"), mine).picks.cellar).toEqual(["ann", "ben"]);
  });
});

describe("a report", () => {
  const ann = { ...person("ann-id", "ann"), displayName: "Ann" };
  const lines = reportLines(
    { kind: "recommendation", id: "44444444-4444-4444-8444-444444444444", person: ann },
    { what: "Melding over een vriendschapsverzoek", someone: "Someone" },
  );

  it("carries the person's words and exactly the lines they were shown", () => {
    expect(lines.who).toBe("Ann (@ann)");
    expect(reportFeedback("  Rude note, twice.  ", lines)).toEqual({
      category: "other",
      message: "Rude note, twice.\n\nAnn (@ann)",
      location: lines.location,
      device: null,
    });
    expect(lines.location).toContain("44444444-4444-4444-8444-444444444444");
  });

  it("is refused here when it is too short, and fits what the server takes when it is as long as it may be", () => {
    expect(reportFeedback("rude", lines)).toBeNull();
    const long = reportFeedback("x".repeat(REPORT_WORDS_MAX), {
      ...lines,
      who: `${"n".repeat(80)} (@${"h".repeat(20)})`,
    });
    expect(long).not.toBeNull();
    expect(SubmitFeedbackSchema.safeParse(long).success).toBe(true);
  });

  it("says the account name once when there is no other name", () => {
    const only = reportLines(
      { kind: "person", id: "x", person: person("ben") },
      { what: "W", someone: "S" },
    );
    expect(only.who).toBe("@ben");
  });
});

describe("a monogram", () => {
  it("turns oklch into the colour a browser would show", () => {
    expect(oklch(1, 0, 0)).toBe("#ffffff");
    expect(oklch(0, 0, 0)).toBe("#000000");
    expect(oklch(0.62796, 0.25768, 29.234)).toBe("#ff0000");
  });

  it("gives a person the same colours every time, others in the dark", () => {
    expect(avatarColours("ann", "light")).toEqual(avatarColours("ann", "light"));
    expect(avatarColours("ann", "dark")).not.toEqual(avatarColours("ann", "light"));
    expect(avatarColours("ann", "light")).not.toEqual(avatarColours("bob", "light"));
  });

  it("shows the first letter, without the @ and not half of an emoji", () => {
    expect(initialOf(person("x", "ann"))).toBe("A");
    expect(initialOf({ ...person("x"), displayName: "🍷 Club" })).toBe("🍷");
    expect(initialOf(person("x", null))).toBe("?");
  });
});
