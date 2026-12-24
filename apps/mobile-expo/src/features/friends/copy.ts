import { personName, tasteHeadline, type FriendTaste, type PersonCard } from "@cellr/domain";
import type { Translate } from "../places/copy";
import type { ShareSetting } from "./model";

/**
 * THE FRIENDS AREA'S WORDS that are built from data. The web's own (`friends`, `insights`) wherever the web has them,
 * the app's (`mobile.friends`) for what only the app says. Plain TypeScript over a translator, so copy.test.ts checks
 * them in English and Dutch against the real catalogue.
 */

export const nameOf = (t: Translate, person: PersonCard): string =>
  personName(person, t("friends.someone"));

/** "Ann, Ben and Cas"; empty for nobody. */
export const namesOf = (t: Translate, people: readonly PersonCard[]): string =>
  listWords(
    t,
    people.map((person) => nameOf(t, person)),
  );

/** "@ann · friends since Dec 2026": what stands under a name. The account name only when it is not the name itself. */
export function underName(t: Translate, person: PersonCard, detail?: string | null): string {
  const handle =
    person.handle && nameOf(t, person) !== `@${person.handle}` ? `@${person.handle}` : null;
  return [handle, detail].filter(Boolean).join(" · ");
}

/** "friends since Dec 2026" in a list, "friends since December 2026" on their page. */
export const sinceLine = (
  t: Translate,
  iso: string,
  locale: string,
  month: "short" | "long" = "short",
): string =>
  t("friends.friendsSince", {
    date: new Intl.DateTimeFormat(locale, { month, year: "numeric" }).format(new Date(iso)),
  });

/** "4.2" or "4,2": an average, on a scale or among their numbers. */
export const oneDecimal = (value: number, locale: string): string =>
  value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "full, firm and dry": Hermes has no `Intl.ListFormat`, which the web uses, so its two joints are messages. */
export function listWords(t: Translate, words: readonly string[]): string {
  const last = words.at(-1);
  if (last === undefined) return "";
  if (words.length === 1) return last;
  const rest = words.slice(0, -1).join(", ");
  return t(words.length === 2 ? "mobile.friends.listTwo" : "mobile.friends.listMore", {
    rest,
    last,
  });
}

/** "Drinks mostly red. Likes wines that are full, firm and dry." Empty when nothing is known. */
export function tasteSentence(t: Translate, taste: FriendTaste): string {
  const head = tasteHeadline(taste);
  const parts: string[] = [];
  if (head.favouriteType)
    parts.push(
      t("friends.tasteMostly", { type: t(`wineTypes.${head.favouriteType}`).toLowerCase() }),
    );
  if (head.leanings.length > 0)
    parts.push(
      t("friends.tasteLikes", {
        words: listWords(
          t,
          head.leanings.map((l) => t(`friends.leaning.${l}`)),
        ),
      }),
    );
  return parts.join(" ");
}

/** "Chosen friends: Ann and Ben", "All friends" or "Nobody": one sharing setting in words. */
export function settingLine(
  t: Translate,
  setting: ShareSetting,
  friends: readonly (PersonCard & { userId: string })[],
): string {
  if (setting.mode === "friends") return t("friends.modeFriends");
  if (setting.mode === "none") return t("friends.modeNone");
  const names = namesOf(
    t,
    friends.filter((f) => setting.picks.includes(f.userId)),
  );
  return names ? `${t("friends.modeChosen")} (${names})` : t("friends.modeChosen");
}

/** What the row in Profile says under "Friends": who I am to them and what waits, as the web's FriendsEntry. */
export const entryLine = (
  t: Translate,
  me: { handle: string | null } | null,
  requests: number,
  recommendations: number,
): string =>
  [
    me?.handle ? `@${me.handle}` : null,
    requests > 0 ? t("friends.entryRequests", { count: requests }) : null,
    recommendations > 0 ? t("friends.entryRecommendations", { count: recommendations }) : null,
  ]
    .filter(Boolean)
    .join(" · ") || t("friends.entryBody");

/** The words that go out with the share sheet, with my account name when I have one. */
export const shareWords = (t: Translate, me: { handle: string | null; code: string }): string =>
  me.handle
    ? t("friends.shareTextHandle", { handle: me.handle, code: me.code })
    : t("friends.shareText", { code: me.code });
