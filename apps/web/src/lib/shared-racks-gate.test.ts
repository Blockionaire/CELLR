import { describe, expect, it } from "vitest";
import { sharedRacksAccessIn as accessIn, type SharedRacksEnv } from "./shared-racks-gate";

const LOCAL_DB = { NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" };
const DEV = { NODE_ENV: "development", ...LOCAL_DB };
const PREVIEW = {
  NODE_ENV: "production",
  VERCEL: "1",
  VERCEL_ENV: "preview",
  VERCEL_TARGET_ENV: "preview",
};
const PRODUCTION = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production" };
const PROD_DB = { NEXT_PUBLIC_SUPABASE_URL: "https://vvelgyhbjfmjvxkzekyz.supabase.co" };
const CLOSED = { open: false, writes: false };
/** A signed-in person, and someone else. */
const ANN = "3f0e1c62-58a7-4a39-9d0b-7a4f2a1c9e10";
const BOB = "9b2d6a51-0c3e-4f7a-8e21-5d4c3b2a1f00";
/** Everything before the pilot was decided for "someone signed in": the same answer must hold for anyone. */
const sharedRacksAccessIn = (env: SharedRacksEnv, userId: string | null = ANN) =>
  accessIn(env, userId);
/** Every other switch there is, set as far open as it goes. */
const EVERYTHING_ELSE = {
  CELLR_SMART_CELLAR: "write",
  CELLR_SMART_CELLAR_3D: "1",
  CELLR_SMART_CELLAR_BUILDER: "1",
  CELLR_SMART_CELLAR_PLACEMENT: "1",
  CELLR_SMART_CELLAR_ADVICE: "1",
  CELLR_FEATURES: "all",
  DESIGN_GALLERY: "1",
};

describe("the shared racks gate", () => {
  it("is closed when nothing is set, and for anything but exactly 1", () => {
    for (const value of [undefined, "", "0", "true", "on", "write", " 1", "1 "])
      expect(sharedRacksAccessIn({ ...DEV, CELLR_SHARED_RACKS: value }), String(value)).toEqual(
        CLOSED,
      );
  });

  it("opens in next dev and on a Vercel preview, writing to the local stack", () => {
    expect(sharedRacksAccessIn({ ...DEV, CELLR_SHARED_RACKS: "1" })).toEqual({
      open: true,
      writes: true,
    });
    expect(sharedRacksAccessIn({ ...PREVIEW, ...LOCAL_DB, CELLR_SHARED_RACKS: "1" })).toEqual({
      open: true,
      writes: true,
    });
  });

  it("is NEVER open on production or a deployment that cannot be told, whatever else is set", () => {
    for (const env of [
      PRODUCTION,
      { ...PRODUCTION, VERCEL_TARGET_ENV: "production" },
      { ...PREVIEW, VERCEL_TARGET_ENV: "production" },
      { ...PREVIEW, VERCEL_TARGET_ENV: "staging" },
      { NODE_ENV: "production" },
      { NODE_ENV: "test" },
      {},
    ])
      for (const db of [LOCAL_DB, PROD_DB, {}])
        expect(
          sharedRacksAccessIn({ ...env, ...db, ...EVERYTHING_ELSE, CELLR_SHARED_RACKS: "1" }),
          JSON.stringify({ ...env, ...db }),
        ).toEqual(CLOSED);
  });

  it("the authorized Smart Cellar production release does NOT open shared racks", () => {
    expect(
      sharedRacksAccessIn({
        ...PRODUCTION,
        ...PROD_DB,
        ...EVERYTHING_ELSE,
        CELLR_SMART_CELLAR_PRODUCTION_DATABASE: "vvelgyhbjfmjvxkzekyz.supabase.co",
        CELLR_SHARED_RACKS: "1",
      }),
    ).toEqual(CLOSED);
  });

  it("never writes to the production database, not from a preview and not from next dev", () => {
    for (const env of [PREVIEW, { NODE_ENV: "development" }]) {
      expect(sharedRacksAccessIn({ ...env, ...PROD_DB, CELLR_SHARED_RACKS: "1" })).toEqual({
        open: true,
        writes: false,
      });
      // naming production as "the test database" opens nothing
      expect(
        sharedRacksAccessIn({
          ...env,
          ...PROD_DB,
          CELLR_SHARED_RACKS: "1",
          CELLR_SMART_CELLAR_WRITE_DATABASE: "vvelgyhbjfmjvxkzekyz.supabase.co",
        }).writes,
      ).toBe(false);
    }
  });

  it("writes to a hosted database only when this deployment declares exactly that host as its test database", () => {
    const hosted = { NEXT_PUBLIC_SUPABASE_URL: "https://isolated-test.supabase.co" };
    expect(sharedRacksAccessIn({ ...PREVIEW, ...hosted, CELLR_SHARED_RACKS: "1" }).writes).toBe(
      false,
    );
    expect(
      sharedRacksAccessIn({
        ...PREVIEW,
        ...hosted,
        CELLR_SHARED_RACKS: "1",
        CELLR_SMART_CELLAR_WRITE_DATABASE: "another.supabase.co",
      }).writes,
    ).toBe(false);
    expect(
      sharedRacksAccessIn({
        ...PREVIEW,
        ...hosted,
        CELLR_SHARED_RACKS: "1",
        CELLR_SMART_CELLAR_WRITE_DATABASE: "isolated-test.supabase.co",
      }),
    ).toEqual({ open: true, writes: true });
  });

  it("is independent of the Smart Cellar gates: none of them opens it, and it needs none of them", () => {
    expect(sharedRacksAccessIn({ ...DEV, ...EVERYTHING_ELSE })).toEqual(CLOSED);
    expect(
      sharedRacksAccessIn({ ...DEV, CELLR_SMART_CELLAR: "off", CELLR_SHARED_RACKS: "1" }).open,
    ).toBe(true);
  });
});

/** The authorized production release (lib/smart-cellar-release.ts): a Vercel production deployment declaring its DB. */
const RELEASE = {
  ...PRODUCTION,
  ...PROD_DB,
  CELLR_SMART_CELLAR_PRODUCTION_DATABASE: "vvelgyhbjfmjvxkzekyz.supabase.co",
};
const OPEN_WRITING = { open: true, writes: true };

describe("the closed pilot on production (owner decision 2026-12-06)", () => {
  it("is open on the authorized release ONLY for a listed person, with CELLR_SHARED_RACKS=1, writing there", () => {
    const pilot = { ...RELEASE, CELLR_SHARED_RACKS: "1", CELLR_SHARED_RACKS_PILOT_USER_IDS: ANN };
    expect(accessIn(pilot, ANN)).toEqual(OPEN_WRITING);
    // a list of several, with spaces, in another case: the same person
    expect(
      accessIn(
        { ...pilot, CELLR_SHARED_RACKS_PILOT_USER_IDS: ` ${BOB} , ${ANN.toUpperCase()} ` },
        ANN,
      ),
    ).toEqual(OPEN_WRITING);
    expect(accessIn({ ...pilot, CELLR_SHARED_RACKS_PILOT_USER_IDS: `${BOB},${ANN}` }, BOB)).toEqual(
      OPEN_WRITING,
    );
  });

  it("is closed for everyone without a list: merging this changes nothing on production", () => {
    for (const ids of [undefined, "", "   ", ","])
      for (const user of [ANN, BOB, null])
        expect(
          accessIn(
            { ...RELEASE, CELLR_SHARED_RACKS: "1", CELLR_SHARED_RACKS_PILOT_USER_IDS: ids },
            user,
          ),
          `${String(ids)} ${String(user)}`,
        ).toEqual(CLOSED);
  });

  it("is closed for someone who is not on the list, and for nobody signed in", () => {
    const pilot = { ...RELEASE, CELLR_SHARED_RACKS: "1", CELLR_SHARED_RACKS_PILOT_USER_IDS: BOB };
    expect(accessIn(pilot, ANN)).toEqual(CLOSED);
    expect(accessIn(pilot, null)).toEqual(CLOSED);
    expect(accessIn(pilot, "")).toEqual(CLOSED);
    expect(accessIn(pilot, "not-a-user-id")).toEqual(CLOSED);
  });

  it("fails closed for EVERYONE on a malformed list: no wildcard, no partial list in force", () => {
    for (const ids of [
      "*",
      "all",
      "true",
      `${ANN},*`,
      `${ANN},not-a-uuid`,
      `${ANN};${BOB}`,
      `${ANN} ${BOB}`,
      `{${ANN}}`,
      `${ANN.slice(0, -1)}`,
      Array.from({ length: 51 }, () => ANN).join(","),
    ])
      for (const user of [ANN, BOB])
        expect(
          accessIn(
            { ...RELEASE, CELLR_SHARED_RACKS: "1", CELLR_SHARED_RACKS_PILOT_USER_IDS: ids },
            user,
          ),
          `${ids.slice(0, 60)} ${user}`,
        ).toEqual(CLOSED);
  });

  it("a listed person gets nothing without CELLR_SHARED_RACKS=1 (the kill switch closes the pilot too)", () => {
    for (const value of [undefined, "", "0", "true", " 1"])
      expect(
        accessIn(
          { ...RELEASE, CELLR_SHARED_RACKS: value, CELLR_SHARED_RACKS_PILOT_USER_IDS: ANN },
          ANN,
        ),
        String(value),
      ).toEqual(CLOSED);
  });

  it("a listed person gets nothing on a production that is not the authorized release", () => {
    const listed = { CELLR_SHARED_RACKS: "1", CELLR_SHARED_RACKS_PILOT_USER_IDS: ANN };
    for (const env of [
      { ...PRODUCTION, ...PROD_DB }, // no declaration
      { ...PRODUCTION, ...PROD_DB, CELLR_SMART_CELLAR_PRODUCTION_DATABASE: "another.supabase.co" },
      { ...RELEASE, VERCEL_TARGET_ENV: "staging" }, // a custom environment
      { ...RELEASE, VERCEL: undefined }, // not on Vercel
      { NODE_ENV: "production", ...PROD_DB }, // a production build that cannot be told
      { NODE_ENV: "production", ...LOCAL_DB, CELLR_SMART_CELLAR_PRODUCTION_DATABASE: "localhost" },
      { ...PRODUCTION, ...LOCAL_DB, CELLR_SMART_CELLAR_PRODUCTION_DATABASE: "localhost" }, // not a production DB
      {},
    ])
      expect(accessIn({ ...env, ...listed }, ANN), JSON.stringify(env)).toEqual(CLOSED);
  });

  it("previews and next dev are unchanged: open for everyone signed in, whatever the list says", () => {
    for (const ids of [undefined, BOB, "*", "nonsense"])
      for (const user of [ANN, BOB]) {
        expect(
          accessIn(
            { ...DEV, CELLR_SHARED_RACKS: "1", CELLR_SHARED_RACKS_PILOT_USER_IDS: ids },
            user,
          ),
        ).toEqual(OPEN_WRITING);
        expect(
          accessIn(
            {
              ...PREVIEW,
              ...LOCAL_DB,
              CELLR_SHARED_RACKS: "1",
              CELLR_SHARED_RACKS_PILOT_USER_IDS: ids,
            },
            user,
          ),
        ).toEqual(OPEN_WRITING);
        // and a preview on the production database still never writes, listed or not
        expect(
          accessIn(
            {
              ...PREVIEW,
              ...PROD_DB,
              CELLR_SHARED_RACKS: "1",
              CELLR_SHARED_RACKS_PILOT_USER_IDS: ids,
            },
            user,
          ),
        ).toEqual({ open: true, writes: false });
      }
  });

  it("a preview never gains production authority from the release declaration or the list", () => {
    expect(
      accessIn(
        {
          ...PREVIEW,
          ...PROD_DB,
          CELLR_SMART_CELLAR_PRODUCTION_DATABASE: "vvelgyhbjfmjvxkzekyz.supabase.co",
          CELLR_SHARED_RACKS: "1",
          CELLR_SHARED_RACKS_PILOT_USER_IDS: ANN,
        },
        ANN,
      ).writes,
    ).toBe(false);
  });
});
