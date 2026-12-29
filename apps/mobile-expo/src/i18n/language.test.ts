import type { Me } from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../api/client";
import { meKey } from "../api/keys";
import type { SessionSnapshot } from "../auth/session";
import { deferred, fakeTextFile, settle } from "../test/fakes";
import { createLanguage, decide, type KeptLanguage } from "./language";
import type { Locale } from "./locale";

/** CELLR's accounts, as the server has them: anyone's language, and whether they finished onboarding (a name). */
function accounts(start: Record<string, { locale: string; name?: string | null }>) {
  const all = new Map(Object.entries(start));
  const me = (userId: string): Me => {
    const { locale, name = "Sam" } = all.get(userId)!;
    return { userId, email: null, displayName: name, avatarUrl: null, locale } as unknown as Me;
  };
  return { all, me };
}

/** One launch of the app on a phone that keeps `file`. The session starts as "restoring", as auth/session.ts has it. */
function launch(
  server: ReturnType<typeof accounts>,
  file = fakeTextFile(),
  phone: Locale = "en",
  began = fakeTextFile(),
) {
  const device = { locale: phone };
  const language = createLanguage(file, () => device.locale, began);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let snapshot: SessionSnapshot = { status: "restoring", userId: null };
  const listeners = new Set<() => void>();
  const become = (next: SessionSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };
  const patch = vi.fn(async (_path: string, body: unknown) => {
    const userId = snapshot.userId!;
    const account = server.all.get(userId)!;
    server.all.set(userId, { ...account, ...(body as { locale: string }) });
    return server.me(userId);
  });
  language.connect({
    api: { patch } as unknown as ApiClient,
    client,
    session: {
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    },
  });
  return {
    language,
    client,
    file,
    began,
    device,
    patch,
    /** What the session does when it finds somebody in the Keychain. */
    restore: (userId: string | null) =>
      become(userId ? { status: "signedIn", userId } : { status: "signedOut", userId: null }),
    signIn: (userId: string) => {
      become({ status: "signedOut", userId: null });
      become({ status: "signedIn", userId });
    },
    signOut: () => {
      language.clear();
      client.clear();
      become({ status: "signedOut", userId: null });
    },
    /** `GET /me`, answered by the server just now. */
    ask: async (userId: string, answer = async () => server.me(userId)) => {
      await client.fetchQuery({ queryKey: meKey(userId), queryFn: answer, staleTime: 0 });
      await settle();
    },
    shown: (userId: string | null = snapshot.userId) => language.shown(userId, device.locale),
  };
}

const kept = (over: Partial<KeptLanguage>): KeptLanguage => ({
  userId: "a",
  locale: "en",
  server: "en",
  device: "en",
  ...over,
});
const a = { userId: "a", displayName: "Sam", locale: "nl" };

describe("which language wins", () => {
  it.each<[string, KeptLanguage | null, Partial<typeof a> | { displayName: null }, Locale, string]>(
    [
      ["still signed in from an app without this: what is on the screen", null, {}, "en", "en"],
      [
        "signed in here just now: the account's",
        kept({ locale: null, server: null }),
        {},
        "en",
        "nl",
      ],
      ["somebody else's record: the account's", kept({ userId: "b" }), {}, "en", "nl"],
      ["changed elsewhere since: the account's", kept({}), {}, "en", "nl"],
      [
        "the phone's was changed since: the phone's",
        kept({ locale: "nl", server: "nl" }),
        {},
        "nl",
        "nl",
      ],
      [
        "chosen here, not saved yet: the choice",
        kept({ locale: "en", server: "nl" }),
        {},
        "en",
        "en",
      ],
      [
        "a language CELLR does not speak: English",
        kept({ locale: "nl", server: "nl" }),
        { locale: "de" },
        "en",
        "en",
      ],
    ],
  )("%s", (_, before, me, phone, wins) => {
    expect(decide(before, { ...a, ...me }, phone, true)?.locale).toBe(wins);
  });

  it("no record, but this app has kept one before: the account's", () => {
    expect(decide(null, a, "en", false)?.locale).toBe("nl");
  });

  it("nothing is decided for an account without a name: onboarding saves the language with it", () => {
    expect(decide(null, { ...a, displayName: null }, "nl", true)).toBeNull();
  });
});

describe("the app and the account speak one language", () => {
  it("the reported fault: an English screen on an account that says Dutch becomes English there too", async () => {
    const server = accounts({ a: { locale: "nl" } });
    const app = launch(server);
    app.restore("a"); // the update: signed in all along, nothing kept yet
    await app.ask("a");
    expect(app.patch).toHaveBeenCalledExactlyOnceWith("/me", { locale: "en" }, undefined);
    expect(server.all.get("a")!.locale).toBe("en");
    expect(app.shown()).toBe("en");
    await app.ask("a");
    expect(app.patch).toHaveBeenCalledTimes(1);
  });

  it.each<[string, (file: ReturnType<typeof fakeTextFile>) => void]>([
    ["lost, or cleaned up at launch", (file) => file.remove()],
    ["unreadable", (file) => file.write("not json")],
  ])(
    "a record that is %s later on: the account's wins, nothing is written over it",
    async (_, hurt) => {
      const server = accounts({ a: { locale: "nl" } });
      const first = launch(server);
      first.signIn("a");
      await first.ask("a");
      hurt(first.file);
      const second = launch(server, first.file, "en", first.began);
      second.restore("a");
      await second.ask("a");
      expect(second.shown()).toBe("nl");
      expect(second.patch).not.toHaveBeenCalled();
      expect(server.all.get("a")!.locale).toBe("nl");
    },
  );

  it("a record from the version before the marker gets it at the start, though no language changes", async () => {
    const server = accounts({ a: { locale: "nl" } });
    const before = launch(server);
    before.signIn("a");
    await before.ask("a");
    before.began.remove(); // that version never wrote it
    const updated = launch(server, before.file, "en", before.began);
    expect(updated.began.read()).not.toBeNull();
    // the record is lost later on: the account's language wins, not the phone's
    updated.file.remove();
    const later = launch(server, updated.file, "en", updated.began);
    later.restore("a");
    await later.ask("a");
    expect(later.shown()).toBe("nl");
    expect(later.patch).not.toHaveBeenCalled();
  });

  it("when it cannot be told whether one was kept before, the account's wins too", async () => {
    const began = {
      ...fakeTextFile(),
      read: () => {
        throw new Error("no access");
      },
    };
    const app = launch(accounts({ a: { locale: "nl" } }), fakeTextFile(), "en", began);
    app.restore("a");
    await app.ask("a");
    expect(app.shown()).toBe("nl");
    expect(app.patch).not.toHaveBeenCalled();
  });

  it("signing in on another phone brings the account's language, and writes nothing", async () => {
    const app = launch(accounts({ a: { locale: "nl" } }));
    app.signIn("a");
    expect(app.shown()).toBe("en"); // not asked yet: the phone's
    await app.ask("a");
    expect(app.shown()).toBe("nl");
    expect(app.patch).not.toHaveBeenCalled();
  });

  it("a choice in the app is kept across a restart, and saved", async () => {
    const server = accounts({ a: { locale: "en" } });
    const first = launch(server);
    first.signIn("a");
    await first.ask("a");
    await first.language.choose("a", "nl");
    expect(first.shown()).toBe("nl");
    first.language.online();
    await settle();
    expect(server.all.get("a")!.locale).toBe("nl");

    const second = launch(server, first.file);
    second.restore("a");
    expect(second.shown()).toBe("nl"); // at once, without internet too
  });

  it("a choice whose save failed is shown all the same, survives a restart, and is saved when it can be", async () => {
    const server = accounts({ a: { locale: "en" } });
    const first = launch(server);
    first.signIn("a");
    await first.ask("a");
    first.patch.mockRejectedValue(new Error("offline"));
    await first.language.choose("a", "nl");
    first.language.online();
    await settle();
    expect(server.all.get("a")!.locale).toBe("en");

    const second = launch(server, first.file);
    second.restore("a");
    expect(second.shown()).toBe("nl");
    await second.ask("a"); // the account still says English: that is the old answer, not a newer choice
    expect(second.shown()).toBe("nl");
    expect(server.all.get("a")!.locale).toBe("nl");
  });

  it("a change on the website is followed", async () => {
    const server = accounts({ a: { locale: "en" } });
    const app = launch(server);
    app.signIn("a");
    await app.ask("a");
    const wine = (part: string) => ["wine", "a", "house", "v1", part];
    for (const part of ["insight", "extras"]) app.client.setQueryData(wine(part), {});
    server.all.set("a", { locale: "nl" });
    await app.ask("a");
    expect(app.shown()).toBe("nl");
    // a wine's profile comes in the account's language, so it is read again; the rest of the page is not
    expect(app.client.getQueryState(wine("insight"))?.isInvalidated).toBe(true);
    expect(app.client.getQueryState(wine("extras"))?.isInvalidated).toBe(false);
    expect(app.patch).not.toHaveBeenCalled();
  });

  it("iOS set to another language is a new choice, and goes to the account", async () => {
    const server = accounts({ a: { locale: "en" } });
    const app = launch(server);
    app.signIn("a");
    await app.ask("a");
    app.device.locale = "nl";
    expect(app.shown()).toBe("nl");
    await app.ask("a");
    expect(server.all.get("a")!.locale).toBe("nl");
  });

  it("an answer from before the choice does not bring the old language back", async () => {
    const server = accounts({ a: { locale: "en" } });
    const app = launch(server);
    app.signIn("a");
    await app.ask("a");
    const late = deferred<Me>();
    const old = server.me("a");
    const asking = app.ask("a", () => late.promise).catch(() => undefined);
    await app.language.choose("a", "nl");
    app.language.online();
    await settle();
    late.resolve(old);
    await asking;
    await settle();
    expect(app.shown()).toBe("nl");
    expect(server.all.get("a")!.locale).toBe("nl");
    expect(app.client.getQueryData<Me>(meKey("a"))?.locale).toBe("nl");
  });

  it("a copy of the profile kept for offline decides nothing", async () => {
    const app = launch(accounts({ a: { locale: "nl" } }));
    app.restore("a");
    app.client.setQueryData(meKey("a"), { ...a, locale: "nl" });
    await settle();
    expect(app.patch).not.toHaveBeenCalled();
    expect(app.file.text).toBeNull();
  });
});

describe("new accounts, sign-out, and two people on one phone", () => {
  it("a new account gets nothing before its name, then keeps what onboarding saved", async () => {
    const server = accounts({ a: { locale: "en", name: null } });
    const app = launch(server, fakeTextFile(), "nl");
    app.signIn("a");
    await app.ask("a");
    expect(app.shown()).toBe("nl");
    expect(app.patch).not.toHaveBeenCalled();
    server.all.set("a", { locale: "nl", name: "Sam" }); // the name step, with the language on the screen
    await app.ask("a");
    expect(app.shown()).toBe("nl");
    expect(app.patch).not.toHaveBeenCalled();
  });

  it("signed out it is the phone's language again, and the next person gets their own", async () => {
    const server = accounts({ a: { locale: "nl" }, b: { locale: "en" } });
    const app = launch(server);
    app.signIn("a");
    await app.ask("a");
    expect(app.shown()).toBe("nl");
    app.signOut();
    expect(app.file.text).toBeNull();
    expect(app.shown(null)).toBe("en");
    app.signIn("b");
    await app.ask("b");
    expect(app.shown()).toBe("en");
    app.signOut();
    app.signIn("a");
    await app.ask("a");
    expect(app.shown()).toBe("nl");
    expect(app.patch).not.toHaveBeenCalled();
  });

  it("a choice that was never saved is not sent for the next person", async () => {
    const server = accounts({ a: { locale: "en" }, b: { locale: "en" } });
    const app = launch(server);
    app.signIn("a");
    await app.ask("a");
    await app.language.choose("a", "nl");
    app.signOut();
    app.signIn("b");
    await app.ask("b");
    app.language.online();
    await settle();
    expect(app.patch).not.toHaveBeenCalled();
    expect(app.shown()).toBe("en");
  });

  it.each(["", "not json", "{}", '{"userId":"a","locale":"xx","server":null,"device":"en"}'])(
    "a file that says nothing usable (%j) is as good as none",
    (text) => {
      const app = launch(accounts({ a: { locale: "nl" } }), fakeTextFile(text));
      app.restore("a");
      expect(app.shown()).toBe("en");
    },
  );
});
