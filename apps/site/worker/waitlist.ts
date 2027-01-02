import { QUESTIONS, type Answers } from "../src/survey";

/** The waitlist's rules and its database. One hundred founding spots; whoever comes after waits in line. */
export const SPOTS = 100;
/** An unconfirmed founder number goes back after this long, counted from the e-mail. */
export const HOLD_HOURS = 48;
/** An address that was never confirmed is deleted after this long. */
export const FORGET_DAYS = 14;
const HOUR = 3_600_000;
/** The same address gets no second e-mail within this time. */
const RESEND_AFTER = HOUR / 6;

/** A row of the list. An answer nobody gave is null. */
export interface Signup extends Record<keyof Required<Answers>, string | null> {
  id: number;
  email: string;
  founder: number | null;
  link: string;
  key: string;
  created_at: number;
  mailed_at: number | null;
  confirmed_at: number | null;
}

// The lowest founder number nobody has, or null when all are taken. D1 runs one write at a time, so two people who sign
// up in the same moment never get the same number; the unique column is the second lock.
const FREE_SPOT = `(with recursive n(v) as (select 1 union all select v + 1 from n where v < ${SPOTS})
  select min(v) from n where v not in (select founder from signups where founder is not null))`;

/** Trimmed and in lower case, or null when it cannot be an address. The e-mail itself is the real check. */
export function cleanEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 &&
    /^[^\s@<>"',;:\\()[\]]+@[^\s@<>"',;:\\()[\]]+\.[a-z0-9-]{2,}$/.test(email)
    ? email
    : null;
}

export async function takenSpots(db: D1Database): Promise<number[]> {
  const { results } = await db
    .prepare("select founder from signups where founder is not null order by founder")
    .all<{ founder: number }>();
  return results.map((r) => r.founder);
}

/** Puts an address on the list. `known`: it was there already, and nothing changed. */
export async function add(
  db: D1Database,
  email: string,
  now: number,
): Promise<{ signup: Signup; known: boolean }> {
  const made = await db
    .prepare(
      `insert into signups (email, founder, link, key, created_at)
       values (?1, ${FREE_SPOT}, ?2, ?3, ?4) on conflict (email) do nothing returning *`,
    )
    .bind(email, crypto.randomUUID(), crypto.randomUUID(), now)
    .first<Signup>();
  if (made) return { signup: made, known: false };
  const signup = await db
    .prepare("select * from signups where email = ?1")
    .bind(email)
    .first<Signup>();
  if (!signup) throw new Error("signup vanished between insert and read");
  return { signup, known: true };
}

export function mayMail(signup: Signup, now: number): boolean {
  return signup.mailed_at === null || now - signup.mailed_at > RESEND_AFTER;
}

export async function byKey(db: D1Database, key: string): Promise<Signup | null> {
  return db.prepare("select * from signups where key = ?1").bind(key).first<Signup>();
}

/** Confirms the address. A founder number that had gone back is given again if one is left. */
export async function confirm(db: D1Database, link: string, now: number): Promise<Signup | null> {
  return db
    .prepare(
      `update signups set founder = case when confirmed_at is null then coalesce(founder, ${FREE_SPOT}) else founder end,
         confirmed_at = coalesce(confirmed_at, ?2)
       where link = ?1 returning *`,
    )
    .bind(link, now)
    .first<Signup>();
}

/** Takes an address off the list: the row is deleted, and a founder number is free again. */
export async function leave(db: D1Database, link: string): Promise<boolean> {
  const { meta } = await db.prepare("delete from signups where link = ?1").bind(link).run();
  return meta.changes > 0;
}

/** Keeps an answer to one of the questions. Null: there is no such question or answer. False: nobody has this key. */
export async function answer(
  db: D1Database,
  key: string,
  question: unknown,
  given: unknown,
): Promise<boolean | null> {
  const known = QUESTIONS.find((q) => q.id === question);
  if (!known?.options.some(([id]) => id === given)) return null;
  // The column's name comes from our own list, never from the request.
  const { meta } = await db
    .prepare(`update signups set ${known.id} = ?2 where key = ?1`)
    .bind(key, given)
    .run();
  return meta.changes > 0;
}

/** What someone answered so far. */
export const answers = (s: Signup): Answers =>
  Object.fromEntries(QUESTIONS.flatMap(({ id }) => (s[id] === null ? [] : [[id, s[id]]])));

export async function mailed(db: D1Database, id: number, now: number): Promise<void> {
  await db.prepare("update signups set mailed_at = ?2 where id = ?1").bind(id, now).run();
}

export async function stillToMail(db: D1Database, most: number): Promise<Signup[]> {
  const { results } = await db
    .prepare("select * from signups where mailed_at is null order by created_at limit ?1")
    .bind(most)
    .all<Signup>();
  return results;
}

/** Gives back the numbers of people who did not confirm in time, and forgets addresses that never did. */
export async function tidy(
  db: D1Database,
  now: number,
): Promise<{ freed: number; forgotten: number }> {
  const [forgotten, freed] = await db.batch([
    db
      .prepare("delete from signups where confirmed_at is null and created_at < ?1")
      .bind(now - FORGET_DAYS * 24 * HOUR),
    db
      .prepare(
        "update signups set founder = null where confirmed_at is null and founder is not null and mailed_at < ?1",
      )
      .bind(now - HOLD_HOURS * HOUR),
  ]);
  return { freed: freed?.meta.changes ?? 0, forgotten: forgotten?.meta.changes ?? 0 };
}

// ---------- for the admin page
export async function everyone(db: D1Database): Promise<Signup[]> {
  const { results } = await db
    .prepare("select * from signups order by created_at desc, id desc limit 5000")
    .all<Signup>();
  return results;
}

export async function byId(db: D1Database, id: number): Promise<Signup | null> {
  return db.prepare("select * from signups where id = ?1").bind(id).first<Signup>();
}

export async function remove(db: D1Database, id: number): Promise<boolean> {
  const { meta } = await db.prepare("delete from signups where id = ?1").bind(id).run();
  return meta.changes > 0;
}
