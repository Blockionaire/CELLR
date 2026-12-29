/**
 * A LINK TO A PLACE THAT CANNOT BE OPENED YET: it started the app, or it came while nobody was signed in or the launch scene
 * was still up. Who is signed in is only known a moment later, and until then the router allows the sign-in screen alone and
 * forgets where the link went (test/navigation.test.ts). So the place waits here, the app starts on Home, and `OpenPlaceLink`
 * opens it once the tabs are there: over the list of places, so that Back leads somewhere. Also when sign-in or onboarding
 * comes first.
 *
 * - In memory only, the last link only, opened once. Not something of the person's: it came from outside, so signing in (which
 *   wipes what was here before) leaves it. Whether it is a place of theirs is for the server to say, and the place's
 *   own page tells when it is not.
 * - A link that comes while the app can open it is left to the router, which lays the page over what is on the screen.
 */
const OTHER_PAGES = ["new", "edit", "move", "zones"];

/** The place a link leads to, whether it comes as a path, with the app's own scheme or from Expo Go; null for any other. */
export function placeOf(link: string): string | null {
  const path = /^exps?:/i.test(link)
    ? /\/--\/(.*)$/.exec(link)?.[1]
    : /^https?:/i.test(link)
      ? undefined // the app answers to no website's address
      : link.replace(/^[a-z][a-z\d+.-]*:\/\//i, "").replace(/^\//, "");
  const id = /^places\/([\w-]{1,64})\/?(?:[?#].*)?$/.exec(path ?? "")?.[1];
  return id && !OTHER_PAGES.includes(id) ? id : null;
}

export class PlaceLink {
  private id: string | null = null;
  private listeners = new Set<() => void>();
  /** Whether the app can open a page now: `OpenPlaceLink` is there. */
  private ready = 0;

  /**
   * What the router is to do with a link (app/+native-intent.tsx): the link itself; Home, for the one that started the app
   * and waits here; or nothing at all, for one that waits here while the app was already on.
   */
  arrive(link: string, initial: boolean): string {
    const id = placeOf(link);
    if (id === null || (!initial && this.ready > 0)) return link;
    this.id = id;
    for (const listener of this.listeners) listener();
    return initial ? "/" : "";
  }

  waiting = (): string | null => this.id;

  /** The place to open now: once. */
  take(): string | null {
    const id = this.id;
    this.id = null;
    return id;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Until the answer is called, a link is the router's own to open. */
  canOpen = (): (() => void) => {
    this.ready += 1;
    return () => void (this.ready -= 1);
  };
}

export const placeLink = new PlaceLink();
