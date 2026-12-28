import {
  bottleArtUrl,
  CLIENT_PERSON_HEADER,
  type BottleArtRef,
  type ImageRef,
} from "@cellr/domain";
import { bearer, CONSENT_AWARE } from "../../api/client";

/**
 * WHERE A WINE'S PICTURE COMES FROM, as the web chooses it (apps/web/src/features/cellar/wine-picture.tsx): the
 * library's finished bottle picture when there is one, else the household's own label photo, else none (the screen
 * draws the wine's colour instead). Both routes are `authed` and take the bearer token in the image request's own
 * header (contract §3.5; plan §2, "Images"): no token in the URL, so none in the image cache's keys either. The disk
 * cache is keyed by the picture's id, which never changes for other content, and is wiped with everything else
 * (device/image-cache.ts).
 */
export interface PictureSource {
  uri: string;
  headers: Record<string, string>;
  cacheKey: string;
  /** What a failure is remembered by: a picture that was not on the phone is asked for again once there is a connection. */
  tried: string;
  /** Its colour while it loads, when known. */
  blurColor: string | null;
  /** Width over height, when known. */
  aspect: number | null;
}

/**
 * The access token for picture requests together with the person whose session it is (session.ts `person`), read
 * at the same moment: a picture request names its person like every other request (the person header).
 */
export interface PictureToken {
  value: string;
  person: string;
  /** No token: only what the picture cache already has (`savedPictures`). */
  saved?: true;
}

/**
 * While the phone cannot reach CELLR (offline/connection.ts): the pictures already seen, from the image view's own disk
 * cache, by the same cache key. No token is needed or sent; one that is not there fails and the wine is drawn instead.
 */
export const savedPictures = (person: string): PictureToken => ({ value: "", person, saved: true });

/** What every picture request carries: the token and the person it is for, as the shared client's own requests. */
export const pictureHeaders = (token: PictureToken): Record<string, string> =>
  token.saved
    ? {}
    : {
        authorization: bearer(token.value),
        ...CONSENT_AWARE,
        [CLIENT_PERSON_HEADER]: token.person,
      };

export function pictureSource(
  wine: { image: ImageRef | null; art?: BottleArtRef | null },
  wanted: "thumb" | "photo",
  base: string,
  accessToken: PictureToken | null,
): PictureSource | null {
  if (!accessToken) return null;
  const headers = pictureHeaders(accessToken);
  // the small one is what the list has shown, so what the cache is likely to have
  const size = accessToken.saved ? "thumb" : wanted;
  const tried = accessToken.saved ? "saved:" : "";
  if (wine.art)
    return {
      uri: `${base}${bottleArtUrl(wine.art.id)}`,
      headers,
      cacheKey: `art:${wine.art.id}`,
      tried: `${tried}art:${wine.art.id}`,
      blurColor: null,
      aspect: wine.art.height > 0 ? wine.art.width / wine.art.height : null,
    };
  if (wine.image)
    return {
      uri: `${base}/api/v1/images/${encodeURIComponent(wine.image.id)}?size=${size}`,
      headers,
      cacheKey: `image:${wine.image.id}:${size}`,
      tried: `${tried}image:${wine.image.id}:${size}`,
      blurColor: wine.image.blurColor,
      aspect: wine.image.width && wine.image.height ? wine.image.width / wine.image.height : null,
    };
  return null;
}
