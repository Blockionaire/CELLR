import Link from "next/link";
import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { uncountedLine } from "@/lib/uncounted";
import {
  formatStars,
  formatVintage,
  type CellarItem,
  type BottlePhotoInvite,
  type HomeView,
  type OpenedEntry,
  type Reminder,
  reminderWhen,
} from "@cellr/domain";
import { Greeting } from "@/features/account/greeting";
import { BottlePortrait } from "@/features/cellar/bottle-portrait";
import { DrinkLabel } from "@/features/cellar/drink-bits";
import { WinePicture } from "@/features/cellar/wine-picture";
import { FriendRequestsBanner } from "@/features/friends/entry";
import { buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { EmptyState } from "@/ui/empty-state";
import { ChevronRightIcon, StarIcon } from "@/ui/icons";
import { Stars } from "@/ui/stars";
import { BottlePhotoInviteCard } from "./bottle-photo-invite";
import { HeroArt } from "./hero-art";
import { HeroPhotoSlot } from "./hero-photo-slot";
import { ReviewNudge } from "./review-nudge";
import { Today } from "./today";
import { TonightPick } from "./tonight-pick";

/** A figure in the line about the cellar: the number in the ink of the page, its word quieter beside it. */
const figure = (chunks: ReactNode) => (
  <span className="text-[1.0625rem] font-medium text-ink tnum">{chunks}</span>
);

/** "yesterday", "3 days ago", in the viewer's language. */
function whenOpened(iso: string, locale: string, now: number): string {
  const days = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000));
  if (days >= 60) {
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  }
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day");
}

/**
 * Home, as a page rather than a stack of cards (Redesign 2.0 phase 2c, docs/sprints/redesign-2/PHASE-2C.md): the day
 * and the greeting, the cellar in one line of figures, tonight (one bottle of the cellar with its reason, or the
 * question when the cellar has nothing to suggest), the bottles it is time to open standing on the page, what just
 * arrived, and what was opened lately. Anything that needs an answer now (rate last night's bottle, a friend
 * request, a bottle kept for a day that is coming) appears as a line under tonight, and only then.
 */
export async function HomeScreen({
  home,
  name,
  reminders = [],
  photoInvite = null,
}: {
  home: HomeView;
  name: string | null;
  /** One wine of the cellar to invite bottle photos for (secondary: below everything Home is for). */
  photoInvite?: BottlePhotoInvite | null;
  /** Bottles being kept for a day that is coming up. */
  reminders?: readonly Reminder[];
}) {
  const t = await getTranslations("home");
  const tInsights = await getTranslations("insightsEntry");
  const tCommon = await getTranslations("common");
  const locale = await getLocale();
  const empty = home.bottleCount === 0;
  const now = Date.parse(home.generatedAt);

  // A bottle opened in the last three days that you have not said anything about: ask while it is fresh.
  const toRate = home.recentlyOpened.find(
    (o) => !o.rated && now - Date.parse(o.openedAt) < 3 * 86_400_000,
  );
  // What to open, in the order of urgency: the pressing ones first (their own window says so, and a wine past its
  // window is the most pressing of all), then those at their best.
  const best = [
    ...home.drinkSoon,
    ...home.atPeak.filter((p) => !home.drinkSoon.some((s) => s.vintageId === p.vintageId)),
  ].slice(0, 8);
  // Tonight's bottle is a suggestion, so another question than urgency: the server lists the wines at their best
  // first and never one past its window (tonightWines). "Something else" walks through them. With none, Home asks
  // the question instead, and a wine past its window still stands below as something to look at.
  const picks = empty ? [] : (home.tonight ?? []);
  // The bottles to open stand on the page, unless the only one of them is already tonight's bottle.
  const standing =
    !empty &&
    (best.length > 1 ||
      (best.length === 1 && !picks.some((p) => p.vintageId === best[0]!.vintageId)));
  const pastItsBest = standing && best.some((b) => b.drink.phase === "past");
  // The hero shows the cellar's own 2D bottle pictures only (never a photo), chosen by the server: see heroArtWines.
  const heroArt = empty ? [] : (home.heroArt ?? []);
  // No picture yet, but a wine to picture: the hero keeps an empty place for it (and the card below steps aside).
  // With a bottle for tonight the hero is that bottle's: the invitation is the card below.
  const heroInvite = !empty && picks.length === 0 && heroArt.length === 0 ? photoInvite : null;
  // Prices in another currency are never added in (the domain's money.ts): one plain line says so.
  const uncounted = uncountedLine(home.uncounted, tCommon);
  const money =
    home.valueCents === null
      ? null
      : (() => {
          try {
            return new Intl.NumberFormat(locale, {
              style: "currency",
              currency: home.currency ?? "EUR",
              maximumFractionDigits: 0,
            }).format(home.valueCents / 100);
          } catch {
            return null;
          }
        })();

  return (
    <div className="pt-8 lg:pt-14">
      <header>
        <p className="text-caption font-medium uppercase tracking-[0.14em] text-bronze">
          <Today />
        </p>
        <h1 className="mt-1 font-display text-[2.1rem] leading-[2.4rem] text-ink lg:text-[2.75rem] lg:leading-[3rem]">
          <Greeting name={name} />
        </h1>
        {/* The cellar in one line of type, under the greeting: the way into Insights, and it says so (the word
            steps down to a line of its own when the figures need the width). */}
        {!empty && (
          <Link
            href="/insights"
            data-testid="insights-entry"
            className="group -mx-1 mt-1 inline-flex min-h-11 max-w-full flex-wrap items-center gap-x-3 rounded-control px-1 py-1 text-small text-ink-2 transition-colors duration-150 hover:bg-raised"
          >
            <span data-testid="home-summary" className="min-w-0">
              {t.rich("figures", {
                bottles: home.bottleCount,
                wines: home.wineCount,
                n: figure,
              })}
              {money && <> · {t.rich("figuresPaid", { money, n: figure })}</>}
            </span>
            {uncounted && (
              <span data-testid="home-uncounted" className="basis-full text-caption text-ink-3">
                {uncounted}
              </span>
            )}
            <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-accent-fg">
              {tInsights("title")}
              <ChevronRightIcon
                size={16}
                className="shrink-0 transition-transform duration-200 ease-spring group-hover:translate-x-0.5"
              />
            </span>
          </Link>
        )}
      </header>

      {/* Tonight and, beside it on a wide screen, the bottles to open. What needs an answer now comes straight
          after tonight on a phone, and under both on a wide screen. */}
      <div
        className={cn(
          standing &&
            "lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start lg:gap-x-10",
        )}
      >
        {picks.length > 0 ? (
          <TonightPick picks={picks} />
        ) : (
          <TonightHero
            eyebrow={t("heroEyebrow")}
            title={t("heroTitle")}
            body={empty ? t("heroEmpty") : t("heroFilled")}
            cta={t("heroCta")}
            art={heroArt}
            slot={heroInvite ? <HeroPhotoSlot invite={heroInvite} /> : null}
          />
        )}
        {toRate && (
          <div className="lg:order-last lg:col-span-2">
            <ReviewNudge entry={toRate} when={whenOpened(toRate.openedAt, locale, now)} />
          </div>
        )}
        {/* The bottles to open, standing on the page. One alone is already tonight's bottle, above. */}
        {standing && (
          <section className="mt-8 lg:mt-16" aria-labelledby="best">
            <SectionHeader id="best" title={t("toOpen")} />
            <ul
              data-testid="best-shelf"
              // a row that scrolls sideways until the screen is wide enough for a grid (up to six bottles)
              className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-2 overflow-x-auto px-5 pb-2 pt-1 scrollbar-none md:-mx-8 md:scroll-px-8 md:gap-6 md:px-8 lg:mx-0 lg:grid lg:snap-none lg:grid-cols-3 lg:gap-x-2 lg:gap-y-6 lg:overflow-visible lg:px-0"
            >
              {best.map((item, i) => (
                <StandingBottle key={item.vintageId} item={item} index={i} />
              ))}
            </ul>
            {/* A wine past its window is no suggestion, and no verdict either: said once, in words. */}
            {pastItsBest && (
              <p data-testid="past-note" className="mt-2 max-w-prose text-small text-ink-2">
                {t("pastNote")}
              </p>
            )}
          </section>
        )}
      </div>

      <FriendRequestsBanner />

      {/* The way to Ratings: what I have rated so far, one tap from Home (once there is something to rate). A line
          of the page, not a card. */}
      {((home.myRatings?.wines ?? 0) > 0 || home.recentlyOpened.length > 0) && (
        <Link
          href="/ratings"
          data-testid="home-ratings"
          // one hairline under each line: two lines in a row read as a list, not as two boxes
          className={cn(
            "group flex min-h-14 items-center gap-3 border-b border-hairline py-2.5 transition-colors duration-150 hover:bg-raised/60",
            standing ? "mt-6 border-t" : "mt-1",
          )}
        >
          <StarIcon size={18} fill="currentColor" className="shrink-0 text-accent-fg" />
          {(home.myRatings?.wines ?? 0) > 0 ? (
            <span className="min-w-0 flex-1">
              <span className="block text-body text-ink">{t("ratingsTitle")}</span>
              <span className="block text-small text-ink-2 tnum">
                {t("ratingsSummary", {
                  count: home.myRatings!.wines,
                  average: home.myRatings!.average?.toFixed(1) ?? "—",
                })}
              </span>
            </span>
          ) : (
            <span className="min-w-0 flex-1 text-body text-ink">{t("ratingsStart")}</span>
          )}
          <ChevronRightIcon
            size={18}
            className="shrink-0 text-ink-3 transition-transform duration-200 ease-spring group-hover:translate-x-0.5"
          />
        </Link>
      )}

      {reminders.length > 0 && (
        <section className="mt-10" aria-labelledby="coming-up">
          <SectionHeader id="coming-up" title={t("comingUp")} />
          <ul className="flex flex-col gap-1" data-testid="reminders">
            {reminders.map((r) => {
              const when = reminderWhen(r.daysUntil);
              return (
                <li key={r.bottleId}>
                  <article className="relative flex min-h-14 items-center gap-4 rounded-[16px] px-1 py-2 transition-colors duration-150 hover:bg-raised/60">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-title text-ink">
                        <Link
                          href={`/cellar/${r.vintageId}`}
                          className="after:absolute after:inset-0"
                        >
                          {r.title}
                        </Link>
                      </h3>
                      <p className="text-small text-ink-2">
                        {r.wineName} · <span className="tnum">{formatVintage(r.year)}</span>
                      </p>
                    </div>
                    <p
                      className={cn(
                        "shrink-0 text-small font-medium",
                        when === "overdue" ? "text-danger" : "text-accent-fg",
                      )}
                    >
                      {t(`reminder.${when}`, { days: Math.abs(r.daysUntil) })}
                    </p>
                  </article>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {empty ? (
        <EmptyState
          className="mt-8"
          title={t("emptyTitle")}
          body={t("emptyBody")}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link href="/scan" className={buttonStyles({ variant: "primary", size: "lg" })}>
                {t("emptyAction")}
              </Link>
              <Link
                href="/cellar/add"
                className={buttonStyles({ variant: "secondary", size: "lg" })}
              >
                {t("addBottle")}
              </Link>
            </div>
          }
        />
      ) : (
        <>
          <Shelf
            id="added"
            title={t("recentlyAdded")}
            more={
              <Link
                href="/cellar"
                className="inline-flex min-h-11 items-center gap-1 text-small font-medium text-accent-fg"
              >
                {t("seeAll")}
                <ChevronRightIcon size={16} />
              </Link>
            }
          >
            {home.recentlyAdded.map((item, i) => (
              <ShelfCard
                key={item.vintageId}
                item={item}
                index={i}
                // one picture per wine carries the morph into its page
                shared={!best.some((b) => b.vintageId === item.vintageId)}
              />
            ))}
          </Shelf>
        </>
      )}

      {/* Also with every bottle drunk: what was opened lately (and still waiting for a word) stays in view. */}
      {home.recentlyOpened.length > 0 && (
        <section className="mt-10" aria-labelledby="opened">
          <SectionHeader id="opened" title={t("openedLately")} />
          <ul className="flex flex-col gap-1">
            {home.recentlyOpened.slice(0, 3).map((o) => (
              <li key={o.bottleId}>
                <OpenedRow
                  entry={o}
                  when={whenOpened(o.openedAt, locale, now)}
                  rateLabel={t("rateIt")}
                  starsLabel={
                    o.myScore === null ? "" : t("ratedStars", { stars: formatStars(o.myScore) })
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Secondary, below everything Home is for. */}
      {!empty && photoInvite && !heroInvite && <BottlePhotoInviteCard invite={photoInvite} />}
    </div>
  );
}

/**
 * The one big question, in the deep wine colour of both themes: the way in ("Help me choose", the one action; the
 * whole card leads there too) and, beside it, the person's own bottles as finished 2D pictures standing in the
 * candlelight (one on a phone, two on a wide screen). With no picture yet it may hold an empty place for one (a
 * separate button: photos, not Tonight), or nothing at all.
 */
function TonightHero({
  eyebrow,
  title,
  body,
  cta,
  art,
  slot,
}: {
  eyebrow: string;
  title: string;
  body: string;
  cta: string;
  /** Wines of the cellar with a published 2D picture, the first the most fitting (at most two are shown). */
  art: CellarItem[];
  /** The empty place for a bottle picture (its own control), when there is no picture to show. */
  slot: ReactNode;
}) {
  return (
    <section
      aria-labelledby="tonight-title"
      data-testid="tonight-hero"
      className="group/hero relative mt-6 overflow-hidden rounded-[28px] bg-hero text-hero-ink shadow-raised"
    >
      {/* candlelight: a warm glow in the corner where the bottles stand */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[radial-gradient(closest-side,rgb(227_194_133/0.32),transparent)]"
      />
      <div className="relative flex items-stretch gap-2 p-5 md:gap-6 md:p-8">
        <div className="min-w-0 flex-1">
          <p className="text-caption font-medium uppercase tracking-[0.18em] text-hero-gold">
            {eyebrow}
          </p>
          <h2
            id="tonight-title"
            className="mt-2 max-w-[11ch] font-display text-[2rem] leading-[2.15rem] text-balance md:max-w-[16ch] md:text-[3rem] md:leading-[1.02]"
          >
            {title}
          </h2>
          <p className="mt-2 max-w-[15rem] text-small text-hero-ink/80 md:mt-3 md:max-w-xs md:text-body">
            {body}
          </p>
          {/* The one action. Its tap area covers the whole card (the empty bottle place sits above it, its own button). */}
          <Link
            href="/tonight"
            data-testid="tonight-cta"
            className="mt-4 inline-flex rounded-full outline-none after:absolute after:inset-0 after:rounded-[28px] after:content-[''] focus-visible:ring-2 focus-visible:ring-hero-ink focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--hero-from)] md:mt-6"
          >
            {/* the press shows on the button itself; the link around it never moves, so its tap area stays put */}
            <span className="inline-flex h-11 items-center gap-1 rounded-full bg-hero-gold px-5 text-small font-semibold text-[#3a1119] transition-transform duration-200 ease-spring group-active/hero:scale-[0.97] motion-reduce:transition-none">
              {cta}
              <ChevronRightIcon
                size={18}
                className="transition-transform duration-200 ease-spring group-hover/hero:translate-x-0.5"
              />
            </span>
          </Link>
        </div>
        {art.length > 0 ? <HeroBottles wines={art} /> : slot}
      </div>
    </section>
  );
}

/**
 * The cellar's own bottles as their finished 2D pictures, freestanding: no frame, no crop of the bottle, a soft
 * shadow on the floor and a warm halo so dark glass still reads on the wine colour. Decorative (the action is the
 * button beside them). They get a column of their own beside the text, as tall as the text, and fill it: the
 * bottle is as large as the card's own height allows (never taller than the card makes it), centred in its column so
 * it stands clear of the edge. One on a phone; a second, smaller and a little behind, on a wide screen.
 */
function HeroBottles({ wines }: { wines: CellarItem[] }) {
  const [first, second] = wines;
  return (
    <div
      aria-hidden="true"
      data-testid="hero-bottles"
      className="pointer-events-none relative flex w-[25%] max-w-[8.5rem] shrink-0 items-end justify-center self-stretch md:w-[15rem] md:max-w-none md:pr-4"
    >
      {/* candlelight behind the bottles: a warm halo, strongest just above the middle of the glass */}
      <span className="absolute inset-x-[-25%] bottom-[2%] top-[4%] rounded-full bg-[radial-gradient(closest-side_at_50%_55%,rgb(255_226_178/0.28),rgb(255_226_178/0.08)_55%,transparent)]" />
      {/* the floor they stand on: a soft band of light under the glass */}
      <span className="absolute bottom-0 left-1/2 h-4 w-[90%] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgb(255_236_205/0.18),transparent)]" />
      {second && (
        <HeroBottle
          wine={second}
          wideOnly
          className="-mr-4 hidden h-[82%] w-[6.5rem] justify-end md:flex"
        />
      )}
      {first && (
        <HeroBottle
          wine={first}
          className={cn("h-full w-full md:w-[7.5rem]", second && "md:justify-start")}
        />
      )}
    </div>
  );
}

function HeroBottle({
  wine,
  className,
  wideOnly = false,
}: {
  wine: CellarItem;
  className: string;
  wideOnly?: boolean;
}) {
  if (!wine.art) return null;
  return (
    <span
      data-testid="hero-bottle"
      data-vintage-id={wine.vintageId}
      // a frame of fixed size the bottle fills (size container: fitted both ways, never stretched or cut, and
      // nothing around it moves when the picture arrives)
      className={cn(
        "relative flex items-end justify-center pb-1.5 [container-type:size]",
        className,
      )}
    >
      <HeroArt art={wine.art} wideOnly={wideOnly} />
    </span>
  );
}

function SectionHeader({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex min-h-11 items-center justify-between gap-3">
      <h2 id={id} className="font-display text-headline text-ink">
        {title}
      </h2>
      {children}
    </div>
  );
}

/** A row of wines that scrolls sideways on a phone and wraps into a grid on a wide screen. */
function Shelf({
  id,
  title,
  more,
  children,
}: {
  id: string;
  title: string;
  more?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-10" aria-labelledby={id}>
      <SectionHeader id={id} title={title}>
        {more}
      </SectionHeader>
      <ul className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3.5 overflow-x-auto px-5 pb-2 scrollbar-none md:mx-0 md:grid md:snap-none md:grid-cols-4 md:gap-5 md:overflow-visible md:px-0 lg:grid-cols-5">
        {children}
      </ul>
    </section>
  );
}

/**
 * A wine to open, as its own bottle standing on the page: no card around it. The whole of it is the way to the
 * wine's page; where it is in its window is said in words, never by colour alone.
 */
function StandingBottle({ item, index }: { item: CellarItem; index: number }) {
  return (
    <li
      // in the grid of a wide screen a bottle is as wide as its column, so the last of a row stays inside the page
      className="reveal w-[7rem] shrink-0 snap-start md:w-[8.5rem] lg:w-auto"
      style={{ "--i": Math.min(index, 6) } as React.CSSProperties}
    >
      <article className="group/bottle relative flex flex-col items-center text-center">
        <BottlePortrait
          wine={item}
          lit
          className="h-32 w-full transition-transform duration-300 ease-spring group-hover/bottle:-translate-y-1 group-active/bottle:-translate-y-1.5 md:h-40"
        />
        <h3 className="mt-3 line-clamp-2 w-full font-display text-[1.0625rem] leading-[1.15] text-ink">
          <Link href={`/cellar/${item.vintageId}`} className="after:absolute after:inset-0">
            {item.wineName}
          </Link>
        </h3>
        <p className="mt-1 text-caption text-ink-2 tnum">{formatVintage(item.year)}</p>
        <DrinkLabel drink={item.drink} className="mt-0.5 shrink text-caption" />
      </article>
    </li>
  );
}

/** A wine on a shelf: its picture is the card; the words sit quietly underneath. */
function ShelfCard({
  item,
  index,
  shared = false,
}: {
  item: CellarItem;
  index: number;
  shared?: boolean;
}) {
  return (
    <li
      className="reveal w-[8.75rem] shrink-0 snap-start md:w-auto"
      style={{ "--i": Math.min(index, 6) } as React.CSSProperties}
    >
      <article className="group/card relative">
        <WinePicture
          wine={item}
          shared={shared}
          className="aspect-[3/4] w-full rounded-[18px] shadow-raised ring-1 ring-hairline transition-transform duration-300 ease-spring group-hover/card:-translate-y-0.5 group-active/card:scale-[0.97]"
          bottleClassName="h-[80%]"
          stage="wine"
        />
        <p className="mt-2.5 truncate text-caption font-medium uppercase tracking-[0.12em] text-bronze">
          {item.producer}
        </p>
        <h3 className="mt-0.5 line-clamp-2 font-display text-title leading-snug text-ink">
          <Link
            href={`/cellar/${item.vintageId}`}
            className="after:absolute after:inset-0 after:rounded-[18px]"
          >
            {item.wineName}
          </Link>
        </h3>
        <p className="mt-1 text-small text-ink-2 tnum">{formatVintage(item.year)}</p>
      </article>
    </li>
  );
}

function OpenedRow({
  entry,
  when,
  rateLabel,
  starsLabel,
}: {
  entry: OpenedEntry;
  when: string;
  rateLabel: string;
  starsLabel: string;
}) {
  return (
    <article className="relative flex min-h-16 items-center gap-4 rounded-[16px] px-1 py-2 transition-colors duration-150 hover:bg-raised/60">
      <WinePicture
        wine={{ ...entry, image: null }}
        className="h-14 w-11 shrink-0 rounded-[10px]"
        bottleClassName="h-[84%]"
      />
      <div className="min-w-0 flex-1">
        <h3 className="font-display text-title leading-snug text-ink">
          <Link href={`/cellar/${entry.vintageId}`} className="after:absolute after:inset-0">
            {entry.wineName}
          </Link>
        </h3>
        <p className="text-small text-ink-2">
          {entry.producer} · <span className="tnum">{formatVintage(entry.year)}</span>
        </p>
      </div>
      <div className="relative z-10 flex shrink-0 flex-col items-end gap-1">
        <p className="text-small text-ink-2">{when}</p>
        {entry.myScore !== null ? (
          <Stars score={entry.myScore} label={starsLabel} size={14} />
        ) : !entry.rated ? (
          <Link
            href={`/cellar/${entry.vintageId}?rate=${entry.bottleId}`}
            className="inline-flex min-h-8 items-center text-small font-medium text-accent-fg"
          >
            {rateLabel}
          </Link>
        ) : null}
      </div>
    </article>
  );
}
