import {
  DEFAULT_SHARING,
  SHARE_ITEMS,
  type ContentReport,
  type FriendEntry,
  type FriendRating,
  type FriendsView,
  type FriendView,
  type PersonCard,
  type Recommend,
  type Recommendation,
  type Relation,
  type ShareItem,
  type SharingView,
} from "@cellr/domain";
import { jsonResponse } from "./fakes";

/**
 * THE FRIENDS PART OF THE STAND-IN (fake-cellr.ts): `/friends/*`, `/sharing`, `/recommendations/*`, `/me/handle`,
 * `/blocks/*`, `/reports` and `/feedback`, with the server's rules the app depends on (apps/web/src/server/friends/, migrations 0015 and 0016):
 *
 * - a person is found by their exact account name or friend code only;
 * - asking someone who asked me accepts; asking twice answers `already`;
 * - a request is answered once: after that, or once withdrawn, it is 404; declining deletes it;
 * - removing someone who is no friend answers the same `ok`; it takes the sharing picks of both with it;
 * - a friend's page is 404 for anyone who is not a friend, and holds only what that friend shares with me;
 * - recommendations go to friends only, one after the other, until the hour's limit (`hourLeft`): then an error that does
 *   not say who has it. Every send makes a new one, unless the server knows the submission's `key` (`knowsKeys`, as
 *   from migration 0086). And those of someone who is no friend any more are
 *   not listed; dismissing one that is gone is 404.
 * - a block (server/safety/, migration 0086) ends the friendship, a request, the picks and the recommendations between
 *   the two, and neither finds or asks the other; to whom I am blocked by I cannot answer with a block of my own;
 * - a report counts towards the day's limit (`reportsLeft`) whatever comes of it, is refused when nothing of someone
 *   else's is visible under that id, and is kept once while it is open. A second is answered the same;
 * - without 0086 (`safety`) reading blocks says `ready: false` and every write is refused in the server's words.
 */

interface Friendship {
  id: string;
  from: string;
  to: string;
  status: "pending" | "accepted";
}

interface Sent extends Omit<Recommendation, "from"> {
  from: string;
  to: string;
}

const AT = "2026-12-20T12:00:00Z";

export function fakeFriends(newId: (prefix: string) => string) {
  const people = new Map<string, { handle: string | null; name: string | null; code: string }>();
  const ratings = new Map<string, FriendRating[]>();
  const sharing = new Map<string, SharingView>();
  let pairs: Friendship[] = [];
  let sent: Sent[] = [];
  const feedback: unknown[] = [];
  const rules = { hourLeft: 40, knowsKeys: false, safety: true, reportsLeft: 20 };
  const blocks: { by: string; whom: string; at: string }[] = [];
  const reports: (ContentReport & { by: string })[] = [];
  const householdNotes = new Map<string, string>();
  const delivered = new Set<string>();

  const error = (status: number, code: string, message = "") =>
    jsonResponse(status, { error: { code, message, retryable: status >= 500 } });
  const card = (userId: string): PersonCard => ({
    userId,
    handle: people.get(userId)?.handle ?? null,
    displayName: people.get(userId)?.name ?? null,
    friendCode: null,
  });
  const between = (a: string, b: string) =>
    pairs.find((p) => (p.from === a && p.to === b) || (p.from === b && p.to === a));
  const apart = (a: string, b: string) =>
    blocks.some((x) => (x.by === a && x.whom === b) || (x.by === b && x.whom === a));
  /** Ends what is between two people, and takes them out of each other's picks. */
  const part = (a: string, b: string) => {
    pairs = pairs.filter((p) => p !== between(a, b));
    for (const [owner, gone] of [
      [a, b],
      [b, a],
    ] as const) {
      const view = sharingOf(owner);
      const picks = { ...view.picks };
      for (const item of SHARE_ITEMS) picks[item] = picks[item].filter((id) => id !== gone);
      sharing.set(owner, { ...view, picks });
    }
  };
  /** Whether `me` can report this: someone else's, and visible to me. */
  const reportable = (me: string, { kind, id }: ContentReport): boolean => {
    if (kind === "person") return id !== me;
    if (kind === "recommendation")
      return sent.some((r) => r.id === id && r.to === me && areFriends(me, r.from));
    if (kind !== "note") return false;
    const member = householdNotes.get(id);
    if (member) return member !== me;
    return [...ratings].some(
      ([owner, list]) =>
        areFriends(me, owner) &&
        shares(owner, "ratings", me) &&
        list.some((r) => r.id === id && r.note?.trim()),
    );
  };
  const areFriends = (a: string, b: string) => between(a, b)?.status === "accepted";
  const relation = (me: string, other: string): Relation => {
    const pair = between(me, other);
    if (!pair) return "none";
    if (pair.status === "accepted") return "friends";
    return pair.from === me ? "requested" : "incoming";
  };
  const sharingOf = (userId: string): SharingView =>
    sharing.get(userId) ?? {
      modes: { ...DEFAULT_SHARING },
      picks: { ratings: [], taste: [], cellar: [] },
    };
  const shares = (owner: string, item: ShareItem, viewer: string) => {
    const view = sharingOf(owner);
    return (
      view.modes[item] === "friends" ||
      (view.modes[item] === "chosen" && view.picks[item].includes(viewer))
    );
  };

  const overview = (me: string): FriendsView => {
    const entry = (p: Friendship): FriendEntry => ({
      ...card(p.from === me ? p.to : p.from),
      friendshipId: p.id,
      status: p.status,
      direction: p.from === me ? "outgoing" : "incoming",
      since: AT,
    });
    const mine = pairs.filter((p) => p.from === me || p.to === me).map(entry);
    const pending = mine.filter((e) => e.status === "pending");
    return {
      ready: true,
      me: { handle: people.get(me)?.handle ?? null, friendCode: people.get(me)?.code ?? null },
      friends: mine.filter((e) => e.status === "accepted"),
      incoming: pending.filter((e) => e.direction === "incoming"),
      outgoing: pending.filter((e) => e.direction === "outgoing"),
    };
  };

  const page = (me: string, friend: string): FriendView => ({
    person: card(friend),
    since: AT,
    access: {
      ratings: shares(friend, "ratings", me),
      taste: shares(friend, "taste", me),
      cellar: shares(friend, "cellar", me),
    },
    ratings: shares(friend, "ratings", me) ? (ratings.get(friend) ?? []) : null,
    taste: null,
    cellar: shares(friend, "cellar", me) ? { wines: [], racks: [] } : null,
  });

  /** Null: not one of these routes. */
  function route(
    me: string,
    method: string,
    path: string,
    body: unknown,
    query: URLSearchParams,
  ): Response | null {
    const ok = () => jsonResponse(200, { ok: true });
    const called = `${method} ${path}`;
    if (called === "GET /friends") return jsonResponse(200, overview(me));
    if (called === "GET /friends/search") {
      const q = (query.get("q") ?? "").trim().replace(/^@/, "");
      const hit = [...people].find(
        ([id, p]) =>
          id !== me &&
          !apart(me, id) &&
          (p.handle === q.toLowerCase() || p.code === q.toUpperCase()),
      )?.[0];
      return jsonResponse(200, {
        person: hit ? { ...card(hit), relation: relation(me, hit) } : null,
      });
    }
    if (called === "POST /friends") {
      const { userId } = body as { userId: string };
      if (!people.has(userId) || userId === me || apart(me, userId)) return error(404, "NOT_FOUND");
      const pair = between(me, userId);
      if (!pair) {
        pairs.push({ id: newId("friendship"), from: me, to: userId, status: "pending" });
        return jsonResponse(200, { result: "sent" });
      }
      if (pair.status === "accepted" || pair.from === me)
        return jsonResponse(200, { result: "already" });
      pair.status = "accepted";
      return jsonResponse(200, { result: "accepted" });
    }
    const answered = /^\/friends\/requests\/([^/]+)$/.exec(path);
    if (method === "POST" && answered) {
      const pair = pairs.find(
        (p) => p.id === decodeURIComponent(answered[1]!) && p.to === me && p.status === "pending",
      );
      if (!pair) return error(404, "NOT_FOUND");
      if ((body as { accept: boolean }).accept) pair.status = "accepted";
      else pairs = pairs.filter((p) => p !== pair);
      return ok();
    }
    const one = /^\/friends\/([^/]+)$/.exec(path);
    if (one && method === "GET") {
      const friend = decodeURIComponent(one[1]!);
      return areFriends(me, friend) ? jsonResponse(200, page(me, friend)) : error(404, "NOT_FOUND");
    }
    if (one && method === "DELETE") {
      part(me, decodeURIComponent(one[1]!));
      return ok();
    }
    if (called === "GET /blocks")
      return jsonResponse(200, {
        ready: rules.safety,
        people: blocks
          .filter((b) => rules.safety && b.by === me)
          .map((b) => ({ ...card(b.whom), blockedAt: b.at })),
      });
    const lifted = /^\/blocks\/([^/]+)$/.exec(path);
    if (
      called === "POST /blocks" ||
      called === "POST /reports" ||
      (lifted && method === "DELETE")
    ) {
      if (!rules.safety)
        return error(
          500,
          "INTERNAL",
          "Blocking and reporting need one more database step before they work.",
        );
      if (lifted) {
        const whom = decodeURIComponent(lifted[1]!);
        const mine = blocks.findIndex((b) => b.by === me && b.whom === whom);
        if (mine >= 0) blocks.splice(mine, 1);
        return ok();
      }
      if (called === "POST /blocks") {
        const { userId } = body as { userId: string };
        if (blocks.some((b) => b.by === me && b.whom === userId)) return ok();
        if (!people.has(userId) || userId === me || apart(me, userId))
          return error(404, "NOT_FOUND");
        blocks.unshift({ by: me, whom: userId, at: AT });
        part(me, userId);
        sent = sent.filter(
          (r) => !((r.from === me && r.to === userId) || (r.from === userId && r.to === me)),
        );
        return ok();
      }
      const report = body as ContentReport;
      if (rules.reportsLeft === 0) return error(429, "RATE_LIMITED");
      rules.reportsLeft -= 1;
      if (!reportable(me, report)) return error(404, "NOT_FOUND");
      if (!reports.some((r) => r.by === me && r.kind === report.kind && r.id === report.id))
        reports.push({ ...report, by: me });
      return ok();
    }
    if (called === "PUT /me/handle") {
      const { handle } = body as { handle: string };
      if ([...people].some(([id, p]) => id !== me && p.handle === handle))
        return error(409, "CONFLICT", "That account name is taken.");
      people.set(me, { ...people.get(me)!, handle });
      return jsonResponse(200, { handle });
    }
    if (called === "GET /sharing") return jsonResponse(200, sharingOf(me));
    if (called === "PUT /sharing") {
      sharing.set(me, body as SharingView);
      return jsonResponse(200, sharingOf(me));
    }
    if (called === "GET /recommendations") {
      const items = sent
        .filter((r) => r.to === me && areFriends(me, r.from))
        .map(({ to: _to, ...r }): Recommendation => ({ ...r, from: card(r.from) }));
      return jsonResponse(200, {
        ready: true,
        items,
        unseen: items.filter((r) => r.seenAt === null).length,
      });
    }
    if (called === "POST /recommendations") {
      const input = body as Recommend;
      const to = input.friendIds.filter((id) => areFriends(me, id));
      if (to.length === 0) return error(404, "NOT_FOUND");
      for (const friend of to) {
        const once = `${me} ${input.key} ${friend}`;
        if (rules.knowsKeys && input.key && delivered.has(once)) continue;
        if (rules.hourLeft === 0) return error(429, "RATE_LIMITED");
        rules.hourLeft -= 1;
        delivered.add(once);
        recommend(me, friend, input.note || null);
      }
      return jsonResponse(200, { sent: to.length });
    }
    if (called === "POST /recommendations/seen") {
      for (const r of sent) if (r.to === me) r.seenAt ??= AT;
      return ok();
    }
    const rec = /^\/recommendations\/([^/]+)(\/save)?$/.exec(path);
    if (rec) {
      const found = sent.find((r) => r.to === me && r.id === decodeURIComponent(rec[1]!));
      if (!found) return error(404, "NOT_FOUND");
      if (method === "POST" && rec[2]) found.savedAt ??= AT;
      else if (method === "DELETE" && !rec[2]) sent = sent.filter((r) => r !== found);
      else return null;
      return ok();
    }
    if (called === "POST /feedback") {
      feedback.push(body);
      return ok();
    }
    return null;
  }

  /** `from` sent `to` a wine (as `POST /recommendations` does). */
  function recommend(from: string, to: string, note: string | null = null, wine = "Cuvée Tip") {
    const id = newId("recommendation");
    sent.push({
      id,
      from,
      to,
      producer: `Tipped by ${from}`,
      wine,
      year: 2020,
      type: "red",
      region: null,
      countryCode: "FR",
      note,
      createdAt: AT,
      seenAt: null,
      savedAt: null,
    });
    return id;
  }

  return {
    route,
    rules,
    recommend,
    /** A person friends can find. */
    person(userId: string, handle: string | null, code: string, name: string | null = null) {
      people.set(userId, { handle, code, name });
    },
    ask(from: string, to: string) {
      const id = newId("friendship");
      pairs.push({ id, from, to, status: "pending" });
      return id;
    },
    befriend(a: string, b: string) {
      pairs.push({ id: newId("friendship"), from: a, to: b, status: "accepted" });
    },
    /** The other side ends it, outside the app. */
    end(a: string, b: string) {
      pairs = pairs.filter((p) => p !== between(a, b));
    },
    /** What someone shares, changed outside the app. */
    shares(
      userId: string,
      change: Partial<SharingView["modes"]>,
      picks: Partial<SharingView["picks"]> = {},
    ) {
      const now = sharingOf(userId);
      sharing.set(userId, {
        modes: { ...now.modes, ...change },
        picks: { ...now.picks, ...picks },
      });
    },
    rated(userId: string, list: FriendRating[]) {
      ratings.set(userId, list);
    },
    recommendationsTo: (userId: string) => sent.filter((r) => r.to === userId),
    /** A written tasting of a member of the asker's household. */
    householdNote(id: string, author: string) {
      householdNotes.set(id, author);
    },
    blocks,
    reports,
    feedback,
  };
}
