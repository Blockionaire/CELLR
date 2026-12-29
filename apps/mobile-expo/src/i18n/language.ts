import type { Me } from "@cellr/domain";
import type { QueryClient } from "@tanstack/react-query";
import type { ApiClient } from "../api/client";
import { meKey } from "../api/keys";
import { updateProfile } from "../api/me";
import type { SessionManager } from "../auth/session";
import type { TextFile } from "../features/insights/price-rounds";
import { isLocale, pickLocale, type Locale } from "./locale";

/**
 * ONE LANGUAGE, FOR THE APP, THE WEBSITE AND THE SERVER (docs/LANGUAGE.md). The account's language (`Me.locale`) is what
 * the server writes in (wine profiles, the sommelier, notifications) and what the website shows. The app shows the same
 * one: it keeps, per person, what it shows and what the account last said, and whichever of the two moved wins.
 *
 * What decides, each time `GET /me` was really answered (`decide`):
 * - nobody has a name yet (a new account): nothing is sent. The app speaks the phone's language, and onboarding saves
 *   that language with the name. Not before: an account that was never finished must stay recognisable as one
 *   (migration 0093 takes a language other than English for a sign that it was used);
 * - signed in on this phone just now: the account's language, whatever the phone's;
 * - still signed in from before the app kept this: the language on the screen, which was the phone's. The person has been
 *   reading the app in it, and the account's may be one that nobody looked at in years. Once per install: an empty
 *   second file says that this app has kept a language before. When that is there and the record is not (lost,
 *   unreadable, cleaned up at launch), the account's wins, and nothing is written over it;
 * - the phone's own language (or iOS's setting for this app) was changed since: that one, as the latest choice;
 * - the account's language was changed elsewhere (the website, another phone): that one;
 * - chosen here and not saved yet: the choice, sent again until the account has it.
 *
 * What is kept is one small file (device/language-file.ts): the person's id, two languages and the phone's. Every wipe
 * deletes it (wipe.ts), so signed out the app speaks the phone's language, and the next person starts with their own.
 */
export interface KeptLanguage {
  userId: string;
  /** What the app speaks for this person; null: signed in here, and the account has not been asked yet. */
  locale: Locale | null;
  /** What the account last said, or took; null: not known. Another one than `locale`: that is still to be saved. */
  server: Locale | null;
  /** The phone's language when this was written. */
  device: Locale;
}

/**
 * The language for this person now that the account answered; null when there is nothing to decide yet. `first`: this
 * install has never kept one, so without a record it is the first start after the update.
 */
export function decide(
  kept: KeptLanguage | null,
  me: Pick<Me, "userId" | "displayName" | "locale">,
  device: Locale,
  first: boolean,
): KeptLanguage | null {
  if (me.displayName === null) return null;
  const server = pickLocale([me.locale]);
  const now = (locale: Locale): KeptLanguage => ({ userId: me.userId, locale, server, device });
  if (kept === null) return now(first ? device : server);
  if (kept.userId !== me.userId || kept.locale === null) return now(server);
  if (kept.device !== device) return now(device);
  const unsaved = kept.locale !== kept.server;
  return now(unsaved ? kept.locale : server);
}

function read(text: string | null): KeptLanguage | null {
  if (text === null) return null;
  try {
    const { userId, locale, server, device } = JSON.parse(text) as Record<string, unknown>;
    const known = (value: unknown): value is Locale | null =>
      value === null || (typeof value === "string" && isLocale(value));
    if (typeof userId !== "string" || !known(locale) || !known(server)) return null;
    if (!known(device) || device === null) return null;
    return { userId, locale, server, device };
  } catch {
    return null;
  }
}

export interface LanguageLinks {
  api: ApiClient;
  client: QueryClient;
  session: Pick<SessionManager, "getSnapshot" | "subscribe">;
}

/** `began`: the empty file that says this install has kept a language before. No wipe takes it away: it names nobody. */
export function createLanguage(file: TextFile, device: () => Locale, began: TextFile) {
  let first: boolean;
  try {
    first = began.read() === null;
  } catch {
    first = false; // not known: then nothing is written over the account's language
  }
  let links: LanguageLinks | null = null;
  let kept: KeptLanguage | null = null;
  let saving: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  try {
    kept = read(file.read());
  } catch {
    // a file that cannot be read: the account's answer decides again
  }
  // A record without the marker is from the app version before the marker. Written now: while no language changes, nothing
  // else would, and a record lost later on would then pass for the first start after the update.
  if (kept && first) {
    first = false;
    try {
      began.write("");
    } catch {
      // the next start tries again
    }
  }

  const keep = (next: KeptLanguage) => {
    const accountChanged =
      kept?.userId === next.userId && kept.server !== null && kept.server !== next.server;
    kept = next;
    // The server gives a wine's profile in the account's language when it can (wineInsightKey): what was read before is
    // read again, on the page that is open at once and on the others when they are.
    if (accountChanged)
      void links?.client.invalidateQueries({
        predicate: ({ queryKey }) => queryKey[0] === "wine" && queryKey[4] === "insight",
      });
    try {
      file.write(JSON.stringify(next));
      // After the record, never before it: an app killed in between still has the record to go by.
      if (first) began.write("");
      first = false;
    } catch {
      // kept for this launch only
    }
    for (const listener of listeners) listener();
  };

  /** The account took this language: an answer that was on its way from before must not bring the old one back. */
  const saved = async (me: Me): Promise<void> => {
    if (!links) return;
    await links.client.cancelQueries({ queryKey: meKey(me.userId) });
    if (links.session.getSnapshot().userId !== me.userId) return;
    links.client.setQueryData(meKey(me.userId), me);
    if (kept?.userId === me.userId) keep({ ...kept, server: pickLocale([me.locale]) });
  };

  /** Sends what the account does not have yet, one request at a time. A failure waits for the next answer. */
  const save = (): Promise<void> => {
    if (saving) return saving;
    const now = kept;
    if (!links || !now || now.locale === null || now.locale === now.server)
      return Promise.resolve();
    if (links.session.getSnapshot().userId !== now.userId) return Promise.resolve();
    saving = updateProfile(links.api, { locale: now.locale })
      .then(saved)
      .catch(() => undefined)
      .finally(() => (saving = null));
    return saving;
  };

  return {
    /** Once, at launch: the wipe's list (which has `clear`) is made before the session and the API client. */
    connect(next: LanguageLinks): void {
      links = next;
      let before = next.session.getSnapshot();
      next.session.subscribe(() => {
        const now = next.session.getSnapshot();
        const signedInHere =
          now.status === "signedIn" && now.userId !== null && before.status === "signedOut";
        before = now;
        if (signedInHere && now.userId !== null)
          keep({ userId: now.userId, locale: null, server: null, device: device() });
      });
      next.client.getQueryCache().subscribe((event) => {
        // Only what the server answered just now: `manual` is data put there by the app, the saved copy's among it.
        if (event.type !== "updated" || event.action.type !== "success" || event.action.manual)
          return;
        const { queryKey, state } = event.query;
        const me = state.data as Me | undefined;
        if (queryKey[0] !== "me" || !me || me.userId !== queryKey[1]) return;
        if (next.session.getSnapshot().userId !== me.userId) return;
        const decided = decide(kept, me, device(), first);
        if (!decided) return;
        if (JSON.stringify(decided) !== JSON.stringify(kept)) keep(decided);
        void save();
      });
    },

    /** The language to show: this person's, or the phone's when nobody is signed in or theirs is not known yet. */
    shown(userId: string | null, phone: Locale): Locale {
      if (userId === null || kept?.userId !== userId || kept.device !== phone) return phone;
      return kept.locale ?? phone;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /**
     * Profile › Language: shown at once. The screen saves it itself, to say so when that fails; what it could not save
     * is sent again later. Resolves when nothing of before is on its way any more, so that the last choice lands last.
     */
    async choose(userId: string, locale: Locale): Promise<void> {
      const server = kept?.userId === userId ? kept.server : null;
      keep({ userId, locale, server, device: device() });
      await saving;
    },

    saved,

    /** There is a connection again. */
    online(): void {
      void save();
    },

    /** A cleaner (wipe.ts): throws when the file could not be deleted. */
    clear(): void {
      kept = null;
      for (const listener of listeners) listener();
      file.remove();
    },
  };
}

export type Language = ReturnType<typeof createLanguage>;
