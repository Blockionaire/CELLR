import { describe, expect, it } from "vitest";
import { avatarSource } from "../account/avatar-source";
import { labelSource } from "../places/rack3d/label-photo";
import { pictureSource, savedPictures } from "./image-source";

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

  it("a list asks for its small version, under a key of its own", () => {
    expect(pictureSource({ image, art }, "thumb", BASE, A)).toMatchObject({
      uri: `${BASE}/api/v1/bottle-art/art-1?size=small`,
      cacheKey: "art:art-1:small",
    });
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
      tried: "image:img/1:thumb",
      blurColor: "#402030",
      aspect: 0.75,
    });
  });

  it("without a connection: the small picture already seen, by the same cache key, with no token at all", () => {
    const saved = savedPictures("user-a");
    const label = pictureSource({ image }, "photo", BASE, saved)!;
    expect(label.cacheKey).toBe(pictureSource({ image }, "thumb", BASE, A)!.cacheKey);
    expect(label.uri).toContain("size=thumb");
    expect(label.headers).toEqual({});
    expect(pictureSource({ image, art }, "photo", BASE, saved)!.cacheKey).toBe("art:art-1:small");
    // one that was not on the phone is asked for again when there is a connection
    expect(label.tried).not.toBe(pictureSource({ image }, "thumb", BASE, A)!.tried);
    // these are never kept on the phone: the cellar draws its own label, and a person their initials
    expect(labelSource(image, BASE, saved)).toBeNull();
    expect(avatarSource("/api/v1/avatars/a1", BASE, saved)).toBeNull();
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

  it("without internet, a library picture that is not on the phone gives way to the label photo", () => {
    const image = { id: "p1", blurColor: null, width: 3, height: 4 };
    const wine = { image, art: { id: "a1", width: 1, height: 3 } };
    const saved = savedPictures("user-a");
    const first = pictureSource(wine, "photo", "https://cellr.test", saved)!;
    expect(first.cacheKey).toBe("art:a1:small");
    const next = pictureSource(wine, "photo", "https://cellr.test", saved, first.tried)!;
    expect(next.cacheKey).toBe("image:p1:thumb");
    // that one failed too: no going back and forth
    expect(pictureSource(wine, "photo", "https://cellr.test", saved, first.tried)).toEqual(next);
    // with a connection nothing changes, nor for a wine without a photo
    const token = { value: "t", person: "user-a" };
    const online = pictureSource(wine, "thumb", "https://cellr.test", token, "art:a1:small")!;
    expect(online.cacheKey).toBe("art:a1:small");
    const bare = pictureSource(
      { ...wine, image: null },
      "thumb",
      "https://cellr.test",
      saved,
      first.tried,
    );
    expect(bare!.cacheKey).toBe("art:a1:small");
  });
});
