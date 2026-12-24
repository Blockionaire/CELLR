import { avatarUrl } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { avatarSource, initialOf } from "./avatar-source";

const BASE = "http://192.168.1.20:3000";
const TOKEN = { value: "access-1", person: "user-a" };

describe("a profile photo's address", () => {
  it("is the API's own path on the app's server, with the token and the person in the headers", () => {
    const path = avatarUrl("0b8f", "0b8f/6b1c-22.jpg");
    expect(avatarSource(path, BASE, TOKEN)).toEqual({
      uri: `${BASE}${path}`,
      headers: {
        authorization: "Bearer access-1",
        "x-cellr-ai-consent": "1",
        "x-cellr-person": "user-a",
      },
    });
  });

  it("is nothing without a photo or a token, and the token never goes anywhere else", () => {
    expect(avatarSource(null, BASE, TOKEN)).toBeNull();
    expect(avatarSource("/api/v1/avatars/a?v=1", BASE, null)).toBeNull();
    for (const url of [
      "https://elsewhere.example/api/v1/avatars/a?v=1",
      "//elsewhere.example/api/v1/avatars/a",
      ".elsewhere.example/api/v1/avatars/a",
      "/api/v1/avatars/../me",
      "/api/v1/export",
    ])
      expect(avatarSource(url, BASE, TOKEN), url).toBeNull();
  });
});

describe("the letter shown instead", () => {
  it("is the first of the name", () => {
    expect(initialOf(" élise")).toBe("É");
    expect(initialOf("")).toBe("?");
  });
});
