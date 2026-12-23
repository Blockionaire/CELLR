import { avatarUrl } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { avatarSource, initialOf } from "./avatar-source";

const BASE = "http://192.168.1.20:3000";

describe("a profile photo's address", () => {
  it("is the API's own path on the app's server, with the token in the header", () => {
    const path = avatarUrl("0b8f", "0b8f/6b1c-22.jpg");
    expect(avatarSource(path, BASE, "access-1")).toEqual({
      uri: `${BASE}${path}`,
      headers: { authorization: "Bearer access-1" },
    });
  });

  it("is nothing without a photo or a token, and the token never goes anywhere else", () => {
    expect(avatarSource(null, BASE, "access-1")).toBeNull();
    expect(avatarSource("/api/v1/avatars/a?v=1", BASE, null)).toBeNull();
    for (const url of [
      "https://elsewhere.example/api/v1/avatars/a?v=1",
      "//elsewhere.example/api/v1/avatars/a",
      ".elsewhere.example/api/v1/avatars/a",
      "/api/v1/avatars/../me",
      "/api/v1/export",
    ])
      expect(avatarSource(url, BASE, "access-1"), url).toBeNull();
  });
});

describe("the letter shown instead", () => {
  it("is the first of the name", () => {
    expect(initialOf(" élise")).toBe("É");
    expect(initialOf("")).toBe("?");
  });
});
