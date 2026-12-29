import { placeLink } from "../features/places/place-link";

/**
 * Expo Router asks this about every link that comes from outside, before it opens it (`initial`: the one that started the
 * app). A link to a place that cannot be opened yet waits (features/places/place-link.ts); any other goes its own way.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  return placeLink.arrive(path, initial);
}
