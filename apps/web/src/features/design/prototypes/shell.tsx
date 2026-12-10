"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
import { Sheet } from "@/ui/sheet";
import { StatusPill } from "@/ui/status-pill";
import { ThemeSelector, type ThemePreference } from "@/ui/theme";
import { NOTES, SCREENS, type ScreenKey, type ScreenNotes } from "./notes";

/**
 * What stands around every screen prototype of Redesign 2.0: a line that says it is a prototype on made-up data, the
 * way to the other five, the theme switch, and the review notes. On a phone the prototype fills the screen as the
 * app would, under one slim line, and the notes open in a sheet; on a desktop it stands in a phone-sized frame with
 * the notes beside it.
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
  screens: readonly ScreenKey[];
}> = [
  {
    key: "home",
    label: "Home",
    href: "/design/prototypes/home",
    Icon: HomeIcon,
    screens: ["home", "insights"],
  },
  {
    key: "cellar",
    label: "Kelder",
    href: "/design/prototypes/cellar",
    Icon: CellarIcon,
    screens: ["cellar", "wine"],
  },
  {
    key: "scan",
    label: "Scan",
    href: "/design/prototypes/scan",
    Icon: ScanIcon,
    primary: true,
    screens: ["scan"],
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

const screenOf = (pathname: string): ScreenKey =>
  SCREENS.find((s) => pathname.startsWith(s.href))?.key ?? "home";

export function PrototypeShell({
  initialTheme,
  children,
}: {
  initialTheme: ThemePreference;
  children: ReactNode;
}) {
  const screen = screenOf(usePathname());
  const notes = NOTES[screen];
  const [about, setAbout] = useState(false);

  return (
    <div className="min-h-dvh lg:px-8 lg:pb-16">
      {/* desktop: the review header */}
      <header className="mx-auto hidden max-w-6xl flex-wrap items-center justify-between gap-4 py-6 lg:flex">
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
        aria-label="Prototypes"
        className="mx-auto hidden max-w-6xl flex-wrap gap-2 pb-6 lg:flex"
      >
        <ScreenLinks current={screen} />
      </nav>

      <div className="mx-auto max-w-6xl lg:grid lg:grid-cols-[390px_minmax(0,1fr)] lg:items-start lg:gap-12">
        {/* the device: the whole page on a phone, a frame on a desktop */}
        <div
          data-prototype={screen}
          // On a desktop the frame is 390 wide but the window is not, so everything that follows the window's width
          // is put back to its phone value here: the gutter, the section gap and the page title's size.
          className="relative bg-canvas lg:sticky lg:top-6 lg:h-[844px] lg:overflow-hidden lg:rounded-[44px] lg:border lg:border-hairline lg:shadow-overlay lg:[--gutter:1.25rem] lg:[--section-gap:2.5rem] lg:[&_header_h1]:text-headline lg:[&_header:has(>div>h1)]:pb-3 lg:[&_header:has(>div>h1)]:pt-5"
        >
          <div
            data-prototype-scroller
            className="pb-[calc(var(--nav-height)+1.5rem)] lg:h-full lg:overflow-y-auto lg:overscroll-contain"
          >
            {/* phone: the one line that says what this is */}
            <div className="flex items-center justify-between gap-3 border-b border-hairline bg-raised px-gutter py-1.5 lg:hidden">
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
            {children}
          </div>
          <TabBar screen={screen} />
        </div>

        {/* desktop: the notes beside the device */}
        <aside className="hidden lg:block">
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

function ScreenLinks({ current, onNavigate }: { current: ScreenKey; onNavigate?: () => void }) {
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

/** The app's tab bar, as it is today, leading to the prototypes instead of the app. */
function TabBar({ screen }: { screen: ScreenKey }) {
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
 * app reaches by itself (waiting for an answer, reading a label). Drawn so nobody mistakes it for product UI.
 */
export function PrototypeControl({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mx-gutter mt-3 flex flex-wrap items-center gap-2 rounded-tile border border-dashed border-hairline px-3 py-2">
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
