import { pictureHeaders, type PictureToken } from "../cellar/image-source";

/**
 * Where a profile photo comes from: `GET /avatars/:userId`, whose path the API gives (`Me.avatarUrl`, and each member's).
 * The token and the person go with it, as with every picture (cellar/image-source.ts), so only a path of that one route on the app's own server is ever asked: anything else (another
 * host, another route) is no photo.
 */
export function avatarSource(
  url: string | null | undefined,
  base: string,
  accessToken: PictureToken | null,
): { uri: string; headers: Record<string, string> } | null {
  if (
    !url ||
    !accessToken ||
    accessToken.saved ||
    !/^\/api\/v1\/avatars\/[\w-]+(\?v=[\w.%-]*)?$/.test(url)
  )
    return null;
  return { uri: `${base}${url}`, headers: pictureHeaders(accessToken) };
}

/** The first letter of a name, as the web shows it when there is no photo. */
export const initialOf = (name: string): string => Array.from(name.trim())[0]?.toUpperCase() ?? "?";
