import { describe, expect, it } from "vitest";
import * as keys from "./keys";
import { AFTER_BOTTLE_CHANGE, HOUSEHOLD_KINDS, USER_KINDS } from "./keys";

const U = "user-a";
const H = "house-a";

/** Every key builder, called the way the screens call it. */
const BUILT: readonly (readonly unknown[])[] = [
  keys.meKey(U),
  keys.householdsKey(U),
  keys.pinKey(U),
  keys.friendsKey(U),
  keys.friendKey(U, "friend-1"),
  keys.sharingKey(U),
  keys.recommendationsKey(U),
  keys.blocksKey(U),
  keys.reportedKey(U),
  keys.contributionKey(U),
  keys.homeKey(U, H),
  keys.remindersKey(U, H),
  keys.cellarKey(U, H),
  keys.cellarKey(U, H, "red"),
  keys.wineKey(U, H, "vintage-1"),
  keys.wineInsightKey(U, H, "vintage-1"),
  keys.wineExtrasKey(U, H, "vintage-1"),
  keys.wineSourcesKey(U, H, "vintage-1"),
  keys.wineRatingsKey(U, H, "vintage-1"),
  keys.winesKey(U, H),
  keys.historyKey(U, H),
  keys.catalogKey(U, H, "rioja"),
  keys.racksKey(U, H),
  keys.scanAccessKey(U, H),
  keys.photoStorageKey(U, H),
  keys.storageKey(U, H),
  keys.membersKey(U, H),
  keys.invitesKey(U, H),
  keys.wishlistKey(U, H),
  keys.journalKey(U, H),
  keys.tasteKey(U, H),
  keys.statsKey(U, H),
];

describe("the query keys", () => {
  it("put every kind in exactly one list", () => {
    const all = [...USER_KINDS, ...HOUSEHOLD_KINDS];
    expect(new Set(all).size).toBe(all.length);
  });

  it("start with a known kind and the person, and a household kind with the household next", () => {
    for (const key of BUILT) {
      const [kind, user, household] = key;
      expect([...USER_KINDS, ...HOUSEHOLD_KINDS]).toContain(kind);
      expect(user).toBe(U);
      if (keys.isHouseholdKind(kind)) expect(household).toBe(H);
      // Nothing follows the person, but in the one kind that is about someone else: that friend.
      else expect(key.slice(2)).toEqual(kind === "friend" ? ["friend-1"] : []);
    }
  });

  it("have a builder for every kind", () => {
    const built = new Set(BUILT.map((key) => key[0]));
    for (const kind of [...USER_KINDS, ...HOUSEHOLD_KINDS]) expect(built).toContain(kind);
  });

  it("refresh only household kinds after a bottle changed", () => {
    for (const kind of AFTER_BOTTLE_CHANGE) expect(HOUSEHOLD_KINDS).toContain(kind);
  });

  it("keep one person's key apart from another's, and one household's from another's", () => {
    expect(keys.cellarKey("user-a", H)).not.toEqual(keys.cellarKey("user-b", H));
    expect(keys.cellarKey(U, "house-a")).not.toEqual(keys.cellarKey(U, "house-b"));
  });
});
