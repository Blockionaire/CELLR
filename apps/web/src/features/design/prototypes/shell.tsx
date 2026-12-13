"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import {
  CellarIcon,
  ChevronLeftIcon,
  HomeIcon,
  InfoIcon,
  ProfileIcon,
  ScanIcon,
  SommelierIcon,
  type IconProps,
} from "@/ui/icons";
import { Logo } from "@/ui/logo";
import { Sheet } from "@/ui/sheet";
import { StatusPill } from "@/ui/status-pill";
import { ThemeSelector, type ThemePreference } from "@/ui/theme";
import type { ScreenNotes } from "./notes";
import { SCREENS, VARIANTS, screenOf, variantOf, type Screen, type Variant } from "./variants";

/**
 * What stands around every screen prototype of Redesign 2.0: a line that says it is a prototype on made-up data, the
 * way to the other screens, the variants of this screen, the theme switch, and the review notes. On a phone the
 * prototype fills the screen as the app would, under two slim lines, and the notes open in a sheet; on a desktop it
 * stands in a phone-sized frame with the notes beside it, or (for a variant that has a wide layout) in a wide frame
 * with the app's side bar.
 *
 * Everything that belongs to the prototype and not to the design carries `data-prototype-chrome`, so a comparison
 * picture can leave it out without the prototype itself ever being served without it.
 */
const THEMES = [
  { value: "system", label: "Systeem" },
  { value: "light", label: "Maison" },
  { value: "dark", label: "Noir" },
] as const;

const TABS: ReadonlyArray<{
  key: string;
  label: string;
  href: string | null;
  Icon: (p: IconProps) => ReactNode;
  primary?: boolean;
  /** The prototype screens that light this tab. */
  screens: readonly Screen[];
}> = [
  {
    key: "home",
    label: "Home",
    href: "/design/prototypes/home",
    Icon: HomeIcon,
    screens: ["home"],
  },
  {
    key: "cellar",
    label: "Kelder",
    href: "/design/prototypes/cellar",
    Icon: CellarIcon,
    screens: ["cellar", "wine", "racks", "insights"],
  },
  {
    key: "scan",
    label: "Scan",
    href: "/design/prototypes/scan",
    Icon: ScanIcon,
    primary: true,
    screens: ["scan", "bulk"],
  },
  {
    key: "sommelier",
    label: "Sommelier",
    href: "/design/prototypes/sommelier",
    Icon: SommelierIcon,
    screens: ["sommelier"],
  },
  { key: "profile", label: "Profiel", href: null, Icon: ProfileIcon, screens: [] },
];

export function PrototypeShell({
  initialTheme,
  children,
}: {
  initialTheme: ThemePreference;
  children: ReactNode;
}) {
  const screen = screenOf(usePathname());
  const params = useSearchParams();
  const variant = variantOf(screen, params.get("v"));
  const wide = params.get("d") === "desktop" && variant.desktop === true;
  const notes = variant.notes;
  const [about, setAbout] = useState(false);
  /** This screen's address with another variant or frame, keeping what else it was asked (the wine, a filter). */
  const hrefWith = (change: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(change)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    return `/design/prototypes/${screen}${query ? `?${query}` : ""}`;
  };

  const chooser = (onNavigate?: () => void) => (
    <VariantLinks
      screen={screen}
      current={variant}
      hrefOf={(key) => hrefWith({ v: key, d: null })}
      {...(onNavigate ? { onNavigate } : {})}
    />
  );

  return (
    <div className="min-h-dvh lg:px-8 lg:pb-16">
      {/* desktop: the review header */}
      <header
        data-prototype-chrome
        className="mx-auto hidden max-w-6xl flex-wrap items-center justify-between gap-4 py-6 lg:flex"
      >
        <div className="flex items-center gap-4">
          <Link
            href="/design"
            className="inline-flex items-center gap-1 text-small text-ink-2 hover:text-ink"
          >
            <ChevronLeftIcon size={16} />
            Design system
          </Link>
          <p className="font-display text-title">Redesign 2.0 · schermprototypes</p>
          <StatusPill tone="warning">Fictieve data</StatusPill>
        </div>
        <ThemeSelector label="Thema" initial={initialTheme} options={THEMES} />
      </header>
      <nav
        data-prototype-chrome
        aria-label="Prototypes"
        className="mx-auto hidden max-w-6xl flex-wrap gap-2 pb-3 lg:flex"
      >
        <ScreenLinks current={screen} />
      </nav>
      <div
        data-prototype-chrome
        className="mx-auto hidden max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 pb-6 lg:flex"
      >
        <nav aria-label="Varianten van dit scherm" className="flex flex-wrap items-center gap-2">
          <span className="text-caption font-medium uppercase tracking-[0.12em] text-ink-2">
            Variant
          </span>
          {chooser()}
        </nav>
        {variant.desktop && (
          <nav aria-label="Formaat" className="flex items-center gap-2">
            <span className="text-caption font-medium uppercase tracking-[0.12em] text-ink-2">
              Formaat
            </span>
            <ChoiceLink href={hrefWith({ d: null })} current={!wide}>
              Telefoon
            </ChoiceLink>
            <ChoiceLink href={hrefWith({ d: "desktop" })} current={wide}>
              Desktop
            </ChoiceLink>
          </nav>
        )}
      </div>

      <div
        className={cn(
          "mx-auto max-w-6xl",
          !wide && "lg:grid lg:grid-cols-[390px_minmax(0,1fr)] lg:items-start lg:gap-12",
        )}
      >
        {/* the device: the whole page on a phone, a frame on a desktop */}
        <div
          data-prototype={screen}
          data-variant={variant.key}
          data-frame={wide ? "desktop" : "phone"}
          className={cn(
            "relative bg-canvas lg:overflow-hidden lg:border lg:border-hairline lg:shadow-overlay",
            wide
              ? "lg:grid lg:h-[820px] lg:grid-cols-[168px_minmax(0,1fr)] lg:rounded-[20px]"
              : // The frame is 390 wide but the window is not, so everything that follows the window's width is put
                // back to its phone value here: the gutter, the section gap and the page title's size.
                "lg:sticky lg:top-6 lg:h-[844px] lg:rounded-[44px] lg:[--gutter:1.25rem] lg:[--section-gap:2.5rem] lg:[&_header_h1]:text-headline lg:[&_header:has(>div>h1)]:pb-3 lg:[&_header:has(>div>h1)]:pt-5",
          )}
        >
          {wide && <SideBar screen={screen} />}
          <div
            data-prototype-scroller
            className={cn(
              "@container/frame flex min-h-dvh flex-col lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain",
              !variant.immersive && !wide && "pb-[calc(var(--nav-height)+1.5rem)]",
              wide && "max-lg:pb-[calc(var(--nav-height)+1.5rem)]",
            )}
            // Noir's wine-coloured light from the top of every page (globals.css, on `body`): the frame covers the
            // body, so the phase 1d variants get the same light here and it scrolls away with the page as it does
            // in the app. The phase 1c prototypes stay as they were delivered.
            style={
              variant.key === "1c"
                ? undefined
                : {
                    background:
                      "radial-gradient(120% 520px at 50% 0, var(--page-glow), transparent 100%) no-repeat local",
                  }
            }
          >
            {/* phone: the two lines that say what this is and which variant */}
            <div data-prototype-chrome className="border-b border-hairline bg-raised lg:hidden">
              <div className="flex items-center justify-between gap-3 px-gutter py-1.5">
                <p className="min-w-0 truncate text-caption text-ink-2">
                  Prototype · fictieve data · {notes.title}
                </p>
                <button
                  type="button"
                  onClick={() => setAbout(true)}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-2 text-caption font-medium text-accent-fg"
                >
                  <InfoIcon size={16} />
                  Toelichting
                </button>
              </div>
              {VARIANTS[screen].length > 1 && (
                <nav
                  aria-label="Varianten van dit scherm"
                  className="scrollbar-none flex gap-2 overflow-x-auto px-gutter pb-2"
                >
                  {chooser()}
                </nav>
              )}
            </div>
            {children}
          </div>
          {!variant.immersive && (
            <div className={cn(wide && "lg:hidden")}>
              <TabBar screen={screen} />
            </div>
          )}
        </div>

        {/* desktop: the notes beside (or under) the device */}
        <aside data-prototype-chrome className={cn("hidden lg:block", wide && "lg:mt-10")}>
          <Notes notes={notes} />
        </aside>
      </div>

      {/* phone: the notes, the other prototypes and the theme in a sheet */}
      <Sheet
        open={about}
        onClose={() => setAbout(false)}
        title={`Prototype: ${notes.title}`}
        description="Alles op dit scherm is fictief. Er wordt niets opgeslagen en geen AI aangeroepen."
        closeLabel="Sluiten"
      >
        <div className="flex flex-col gap-5 pb-2">
          <ThemeSelector label="Thema" initial={initialTheme} options={THEMES} />
          <nav aria-label="Prototypes" className="flex flex-wrap gap-2">
            <ScreenLinks current={screen} onNavigate={() => setAbout(false)} />
          </nav>
          <Notes notes={notes} />
          <Link href="/design" className="text-small text-accent-fg underline underline-offset-4">
            Naar het design system
          </Link>
        </div>
      </Sheet>
    </div>
  );
}

function ChoiceLink({
  href,
  current,
  onNavigate,
  children,
}: {
  href: string;
  current: boolean;
  onNavigate?: () => void;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      {...(onNavigate ? { onClick: onNavigate } : {})}
      aria-current={current ? "true" : undefined}
      className={cn(
        "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-caption transition-colors duration-quick",
        current
          ? "border-accent-fg bg-accent/10 font-semibold text-accent-fg"
          : "border-hairline text-ink-2 hover:text-ink",
      )}
    >
      {children}
    </Link>
  );
}

function VariantLinks({
  screen,
  current,
  hrefOf,
  onNavigate,
}: {
  screen: Screen;
  current: Variant;
  hrefOf: (key: string) => string;
  onNavigate?: () => void;
}) {
  return VARIANTS[screen].map((v) => (
    <ChoiceLink
      key={v.key}
      href={hrefOf(v.key)}
      current={v.key === current.key}
      {...(onNavigate ? { onNavigate } : {})}
    >
      {v.label}
    </ChoiceLink>
  ));
}

function ScreenLinks({ current, onNavigate }: { current: Screen; onNavigate?: () => void }) {
  return SCREENS.map((s) => (
    <Link
      key={s.key}
      href={s.href}
      {...(onNavigate ? { onClick: onNavigate } : {})}
      aria-current={s.key === current ? "page" : undefined}
      className={cn(
        "inline-flex h-9 items-center rounded-full px-4 text-small transition-colors duration-quick",
        s.key === current
          ? "bg-accent font-medium text-accent-ink"
          : "bg-raised text-ink-2 hover:text-ink",
      )}
    >
      {s.label}
    </Link>
  ));
}

/** The app's side bar on a wide screen, as it is today, leading to the prototypes instead of the app. */
function SideBar({ screen }: { screen: Screen }) {
  return (
    <nav
      aria-label="Hoofdmenu (prototype)"
      className="hidden flex-col gap-1 border-r border-hairline px-3 py-6 lg:flex"
    >
      <Logo className="mx-2 mb-5 h-14 w-auto self-start text-logo" />
      <Link
        href="/design/prototypes/scan"
        className="mb-3 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-accent text-small font-medium text-accent-ink"
      >
        <ScanIcon size={18} />
        Scan
      </Link>
      {TABS.filter((t) => !t.primary).map(({ key, label, href, Icon, screens }) => {
        const active = screens.includes(screen);
        const classes = cn(
          "flex h-10 items-center gap-3 rounded-full px-3 text-small transition-colors duration-quick",
          active ? "bg-accent/15 font-semibold text-ink" : "text-ink-2 hover:text-ink",
        );
        return href ? (
          <Link
            key={key}
            href={href}
            aria-current={active ? "page" : undefined}
            className={classes}
          >
            <Icon size={20} />
            {label}
          </Link>
        ) : (
          <span
            key={key}
            aria-disabled="true"
            title="Niet in dit prototype"
            className={cn(classes, "opacity-60")}
          >
            <Icon size={20} />
            {label}
          </span>
        );
      })}
    </nav>
  );
}

/** The app's tab bar, as it is today, leading to the prototypes instead of the app. */
function TabBar({ screen }: { screen: Screen }) {
  return (
    <nav
      aria-label="Hoofdmenu (prototype)"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-canvas/95 backdrop-blur-xl pb-safe lg:absolute"
    >
      <ul className="mx-auto grid h-[var(--nav-height)] max-w-md grid-cols-5">
        {TABS.map(({ key, label, href, Icon, primary, screens }) => {
          const active = screens.includes(screen);
          const inner = (
            <>
              {primary ? (
                <span className="relative h-6 w-full">
                  <span className="absolute -top-7 left-1/2 grid size-14 -translate-x-1/2 place-items-center rounded-full bg-accent text-accent-ink shadow-raised ring-4 ring-canvas">
                    <Icon size={26} />
                  </span>
                </span>
              ) : (
                <span
                  className={cn(
                    "grid h-8 w-14 place-items-center rounded-full transition-colors duration-quick",
                    active && "bg-accent/15 text-accent-fg",
                  )}
                >
                  <Icon size={24} />
                </span>
              )}
              <span className="max-w-full whitespace-nowrap px-1 leading-none">{label}</span>
            </>
          );
          const classes = cn(
            "relative flex h-full flex-col items-center justify-center gap-1 text-caption transition-colors duration-quick",
            active ? "font-semibold text-ink" : "font-medium text-ink-3",
          );
          return (
            <li key={key} className="relative">
              {href ? (
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(classes, "hover:text-ink-2 active:opacity-70")}
                >
                  {inner}
                </Link>
              ) : (
                // not one of the six screens: shown so the bar is the real bar, but it leads nowhere here
                <span
                  aria-disabled="true"
                  title="Niet in dit prototype"
                  className={cn(classes, "opacity-60")}
                >
                  {inner}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Notes({ notes }: { notes: ScreenNotes }) {
  const groups: ReadonlyArray<[string, readonly string[]]> = [
    ["Oordeel ten opzichte van de bestaande app", notes.verdict ?? []],
    ["Bewust behouden", notes.kept ?? []],
    ["Vandaag", notes.today],
    ["Voorstel", notes.proposal],
    ["Probeer dit", notes.tryThis],
    ["Hergebruikt", notes.reused],
    ["Verwachte winst", notes.benefits],
    ["Nadelen en keuzes", notes.tradeoffs],
    ["Vraagt aparte goedkeuring", notes.needsApproval],
  ];
  return (
    <div className="max-w-prose">
      <p className="eyebrow">Voorstel voor {notes.route}</p>
      <h2 className="mt-1 font-display text-headline">{notes.title}</h2>
      <div className="mt-5 flex flex-col gap-5">
        {groups
          .filter(([, lines]) => lines.length > 0)
          .map(([title, lines]) => (
            <section key={title}>
              <h3 className="text-small font-semibold text-ink">{title}</h3>
              <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-small text-ink-2 marker:text-ink-3">
                {lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          ))}
      </div>
    </div>
  );
}

/**
 * A control that belongs to the prototype, not to the design: it lets a reviewer put a screen in a state the real
 * app reaches by itself (waiting for an answer, reading a label). Drawn so nobody mistakes it for product UI, and
 * marked as review tooling so a comparison picture leaves it out.
 */
export function PrototypeControl({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      data-prototype-chrome
      className="mx-gutter mt-3 flex flex-wrap items-center gap-2 rounded-tile border border-dashed border-hairline px-3 py-2"
    >
      <span className="text-micro font-medium uppercase tracking-[0.12em] text-ink-3">{label}</span>
      {children}
    </div>
  );
}

export function PrototypeStateButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant={active ? "tonal" : "ghost"}
      size="sm"
      aria-pressed={active}
      onClick={onClick}
      className="h-8 px-3 text-caption"
    >
      {children}
    </Button>
  );
}
