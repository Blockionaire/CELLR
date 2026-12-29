import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  checkedWineIdentity,
  publicWineProfile,
  type CheckedWineIdentity,
  type ConfirmedWineFacts,
} from "@cellr/domain";

/**
 * The identity goes to the database as jsonb (migration 0098), which compares it with the household's own wine. The wines,
 * and what the domain makes of them, stand once: in the database's test, which stores them. Whoever changes a rule here
 * finds this test red, and there whether the database still agrees.
 */
const SQL = readFileSync(
  new URL("../../../../../supabase/tests/99_checked_wine_profiles.test.sql", import.meta.url),
  "utf8",
);
type Case = {
  facts: Omit<ConfirmedWineFacts, "nonVintage" | "volumeStated">;
  identity: unknown;
  wine: unknown;
};
const CASES = JSON.parse(SQL.split("$fixture$")[1] ?? "") as Case[];

/** As the server is to send it: the strings the domain compares, never the ones it shows. */
const sent = (i: CheckedWineIdentity) => ({
  rules: i.rules,
  producer: i.match.producer,
  name: i.match.name,
  country: i.countryCode,
  place: i.match.place,
  type: i.type,
  colour: i.colour,
  vintage: i.vintage,
  volumeMl: i.volumeMl,
  release: i.match.release,
});

it.each(CASES)("the database's test has the domain's own identity: $facts.name", (c) => {
  const made = checkedWineIdentity(
    { ...c.facts, nonVintage: c.facts.year === null, volumeStated: true },
    new Date("2026-12-29T12:00:00Z"),
  );
  if (!made.ok) throw new Error(JSON.stringify(made.problems));
  const { identity } = made;
  const { wine } = publicWineProfile({
    identity,
    region: identity.region,
    appellation: identity.appellation,
    language: "en",
    profile: {
      version: 1,
      summary: "",
      style: "",
      tasting: "",
      aging: "",
      grapes: [],
      abvPercent: null,
      serving: null,
      decantMinutes: null,
      drinkWindow: null,
      structure: null,
      flavors: [],
      pairings: [],
      pairingKinds: [],
      sources: [],
    },
    basis: {},
  });
  expect({ identity: sent(identity), wine }).toEqual({ identity: c.identity, wine: c.wine });
});
