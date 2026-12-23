import { describe, expect, it } from "vitest";
import { pictureSource } from "./image-source";

const BASE = "http://192.168.1.20:3000";
const image = { id: "img/1", blurColor: "#402030", width: 600, height: 800 };
const art = { id: "art-1", width: 300, height: 900 };
const A = { value: "access-1", person: "user-a" };

describe("where a wine's picture comes from", () => {
  it("the library's bottle picture first, with the bearer in the request's header, never in the URL", () => {
    const source = pictureSource({ image, art }, "photo", BASE, A);
    expect(source).toMatchObject({
      // named like every other request: the person of this very token
      headers: {
        authorization: "Bearer access-1",
        "x-cellr-ai-consent": "1",
        "x-cellr-person": "user-a",
      },
      cacheKey: "art:art-1",
      aspect: 1 / 3,
    });
    expect(source!.uri.startsWith(BASE)).toBe(true);
    expect(source!.uri).not.toContain("access-1");
  });

  it("else the household's label photo, in the size asked, cached by its id", () => {
    expect(pictureSource({ image }, "thumb", BASE, A)).toEqual({
      uri: `${BASE}/api/v1/images/img%2F1?size=thumb`,
      headers: {
        authorization: "Bearer access-1",
        "x-cellr-ai-consent": "1",
        "x-cellr-person": "user-a",
      },
      cacheKey: "image:img/1:thumb",
      blurColor: "#402030",
      aspect: 0.75,
    });
  });

  it("nothing without a picture, or without a session", () => {
    expect(pictureSource({ image: null, art: null }, "photo", BASE, A)).toBeNull();
    expect(pictureSource({ image, art }, "photo", BASE, null)).toBeNull();
  });

  it("the cache key is the same for every person, so the wipe, not the key, keeps one person's pictures from another", () => {
    const a = pictureSource({ image }, "photo", BASE, { value: "access-a", person: "user-a" });
    const b = pictureSource({ image }, "photo", BASE, { value: "access-b", person: "user-b" });
    expect(a!.cacheKey).toBe(b!.cacheKey);
    expect(a!.cacheKey).not.toMatch(/access/);
  });
});
