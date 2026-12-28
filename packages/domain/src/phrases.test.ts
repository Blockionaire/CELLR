import { describe, expect, it } from "vitest";
import { phraseFinder } from "./phrases";

describe("finding known phrases in a plain text", () => {
  const find = phraseFinder(["saint julien", "saint", "port", "saint emilion"]);
  it("gives those that are there as whole words, in the order they were given", () => {
    expect(find("chateau saint emilion port")).toEqual([1, 2, 3]);
    expect(find("saint julien")).toEqual([0, 1]);
    expect(find("porto important")).toEqual([]);
    expect(find("")).toEqual([]);
  });
});
