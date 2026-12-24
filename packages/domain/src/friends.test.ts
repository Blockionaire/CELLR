import { describe, expect, it } from "vitest";
import {
  HandleSchema,
  matchesFriendFilter,
  personHue,
  personName,
  sameSharing,
  spacedCode,
  tasteHeadline,
  type FriendTaste,
  type SharingView,
} from "./friends";

describe("an account name", () => {
  it("is tidied: no @, lowercase", () => {
    expect(HandleSchema.parse(" @Wine.Lover_1 ")).toBe("wine.lover_1");
  });
  it("is 3–20 plain characters", () => {
    for (const bad of ["ab", "a b c", "_start", "x".repeat(21), "two..dots", "émile"])
      expect(HandleSchema.safeParse(bad).success).toBe(false);
  });
});

describe("a taste profile in a few words", () => {
  const base: FriendTaste = {
    tastings: 10,
    average: 4,
    byType: [
      { type: "red", count: 7, average: 4.2 },
      { type: "white", count: 3, average: 3.5 },
    ],
    regions: [],
    words: [],
    structure: { body: 4.2, tannin: 3.8, sweetness: 1.2, acidity: 3 },
    favourites: [],
  };
  it("names what they drink most and how they like it", () => {
    expect(tasteHeadline(base)).toEqual({
      favouriteType: "red",
      leanings: ["full", "firm", "dry"],
    });
  });
  it("says nothing it does not know", () => {
    expect(tasteHeadline({ ...base, byType: [], structure: null })).toEqual({
      favouriteType: null,
      leanings: [],
    });
  });
});

describe("what both screens say about a person", () => {
  const ann = { displayName: "Ann", handle: "ann", friendCode: "ABCD2345" };
  it("their name, else @handle, else the code they were found by, else someone", () => {
    expect(personName(ann, "Someone")).toBe("Ann");
    expect(personName({ ...ann, displayName: " " }, "Someone")).toBe("@ann");
    expect(personName({ ...ann, displayName: null, handle: null }, "Someone")).toBe("ABCD2345");
    expect(personName({ displayName: null, handle: null, friendCode: null }, "Someone")).toBe(
      "Someone",
    );
  });
  it("a code in two halves, and a hue that follows the person", () => {
    expect(spacedCode("ABCD2345")).toBe("ABCD 2345");
    expect(personHue("user-a")).toBe(personHue("user-a"));
    expect(personHue("user-a")).not.toBe(personHue("user-b"));
  });
});

describe("sharing and the filter", () => {
  const base: SharingView = {
    modes: { ratings: "friends", taste: "chosen", cellar: "none" },
    picks: { ratings: [], taste: ["a", "b"], cellar: [] },
  };
  it("is the same whatever the order of the picks, and whatever is picked where picks do not count", () => {
    expect(
      sameSharing(base, { ...base, picks: { ratings: ["x"], taste: ["b", "a"], cellar: [] } }),
    ).toBe(true);
    expect(sameSharing(base, { ...base, picks: { ...base.picks, taste: ["a"] } })).toBe(false);
    expect(sameSharing(base, { ...base, modes: { ...base.modes, cellar: "friends" } })).toBe(false);
  });
  it("matches any part, ignoring case; an empty filter matches everything", () => {
    expect(matchesFriendFilter(" CHAB ", "Domaine Test", "Chablis", 2019)).toBe(true);
    expect(matchesFriendFilter("2019", "Chablis", 2019, null)).toBe(true);
    expect(matchesFriendFilter("rioja", "Chablis", 2019, null)).toBe(false);
    expect(matchesFriendFilter("  ", null)).toBe(true);
  });
});
