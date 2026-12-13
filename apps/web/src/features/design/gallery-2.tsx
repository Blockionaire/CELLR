"use client";

import { useState } from "react";
import { Banner } from "@/ui/banner";
import { Button, buttonStyles } from "@/ui/button";
import { Card, cardStyles } from "@/ui/card";
import { BarList } from "@/ui/charts/bar-list";
import { ChartFrame } from "@/ui/charts/chart-frame";
import { ColumnChart } from "@/ui/charts/column-chart";
import { DrinkWindow, phaseOf } from "@/ui/charts/drink-window";
import { LineChart } from "@/ui/charts/line-chart";
import { SegmentedBar } from "@/ui/charts/segmented-bar";
import { Sparkline } from "@/ui/charts/sparkline";
import { TasteRadar } from "@/ui/charts/taste-radar";
import { ChipGroup } from "@/ui/chip-group";
import { ConfirmSheet } from "@/ui/confirm-sheet";
import {
  BottleIcon,
  CameraIcon,
  CheckIcon,
  CopyIcon,
  DotsIcon,
  HeartIcon,
  InfoIcon,
  PinIcon,
  ShareIcon,
} from "@/ui/icons";
import { Menu } from "@/ui/menu";
import { PageHeader } from "@/ui/page-header";
import { ProgressBar, ProgressRing, ProgressSteps } from "@/ui/progress";
import { RollingNumber } from "@/ui/rolling-number";
import { SectionHeader } from "@/ui/section-header";
import { Sheet } from "@/ui/sheet";
import {
  ChatSkeleton,
  StatsSkeleton,
  WineDetailSkeleton,
  WineGridSkeleton,
  WineListSkeleton,
} from "@/ui/skeletons";
import { StarsInput } from "@/ui/stars";
import { StatTile } from "@/ui/stat-tile";
import { StatusPill } from "@/ui/status-pill";
import { Timeline, TimelineGroup, TimelineItem } from "@/ui/timeline";
import { useToast } from "@/ui/toast";
import { Tooltip } from "@/ui/tooltip";
import { Block } from "./block";

/**
 * Design System 2.0 in the gallery: every new token and primitive of Redesign 2.0 phase 1b, each in its own section
 * (and so in its own picture of the visual regression). Every number, wine and date here is made up.
 */

const RADII = [
  ["chip", "8", "rounded-chip", "tags, small marks"],
  ["control", "12", "rounded-control", "inputs"],
  ["tile", "16", "rounded-tile", "blocks inside a card"],
  ["card", "22", "rounded-card", "cards"],
  ["sheet", "28", "rounded-sheet", "sheets"],
  ["full", "∞", "rounded-full", "buttons, pills"],
] as const;

const ELEVATIONS = [
  ["flat", "A hairline, no shadow", "border border-hairline"],
  ["raised", "A card (as today)", "border border-hairline shadow-raised"],
  ["floating", "A menu, a card picked up", "shadow-floating"],
  ["overlay", "A sheet, a dialog", "shadow-overlay"],
] as const;

const euro = (v: number) =>
  new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(v);
const share = (s: number) => `${Math.round(s * 100)}%`;

const REGIONS = [
  { key: "bordeaux", label: "Bordeaux", value: 28 },
  { key: "piemonte", label: "Piemonte", value: 19 },
  { key: "rioja", label: "Rioja", value: 14 },
  { key: "mosel", label: "Mosel", value: 9 },
  { key: "other", label: "Other regions", value: 16 },
];

const PHASES = [
  { key: "young", label: "Still young", value: 22, fill: "bg-young" },
  { key: "ready", label: "Drink now", value: 34, fill: "bg-ready" },
  { key: "peak", label: "At its best", value: 21, fill: "bg-peak" },
  { key: "fading", label: "Fading", value: 9, fill: "bg-fading" },
];

const VINTAGES = [
  { key: "2014", label: "2014", value: 3 },
  { key: "2015", label: "2015", value: 7 },
  { key: "2016", label: "2016", value: 12 },
  { key: "2017", label: "2017", value: 5 },
  { key: "2018", label: "2018", value: 14 },
  { key: "2019", label: "2019", value: 18 },
  { key: "2020", label: "2020", value: 11 },
  { key: "2021", label: "2021", value: 9 },
  { key: "2022", label: "2022", value: 7 },
];

const VALUE = [
  { key: "jan", label: "January", value: 3120 },
  { key: "feb", label: "February", value: 3180 },
  { key: "mar", label: "March", value: 3410 },
  { key: "apr", label: "April", value: 3370 },
  { key: "may", label: "May", value: 3620 },
  { key: "jun", label: "June", value: 3890 },
  { key: "jul", label: "July", value: 3840 },
  { key: "aug", label: "August", value: 4105 },
];

const WINDOW = [
  { key: "young", label: "Still young", from: 2021, to: 2024, fill: "bg-young" },
  { key: "ready", label: "Drink now", from: 2025, to: 2027, fill: "bg-ready" },
  { key: "peak", label: "At its best", from: 2028, to: 2033, fill: "bg-peak" },
  { key: "fading", label: "Fading", from: 2034, to: 2038, fill: "bg-fading" },
];

const TASTE = [
  { key: "body", label: "Body", value: 4 },
  { key: "tannin", label: "Tannin", value: 4 },
  { key: "acidity", label: "Acidity", value: 3 },
  { key: "fruit", label: "Fruit", value: 5 },
  { key: "oak", label: "Oak", value: 2 },
  { key: "sweetness", label: "Sweetness", value: 1 },
];

type WineType = "red" | "white" | "rose" | "sparkling";

export function GalleryTwo() {
  const toast = useToast();
  const [bottles, setBottles] = useState(86);
  const [banner, setBanner] = useState(true);
  const [types, setTypes] = useState<WineType[]>(["red"]);
  const [sort, setSort] = useState<string[]>(["recent"]);
  const [confirm, setConfirm] = useState(false);
  const [footerSheet, setFooterSheet] = useState(false);
  const [rating, setRating] = useState<number | null>(8);
  const [region, setRegion] = useState<string | null>(null);
  const [phase, setPhase] = useState<string | null>(null);
  const [vintage, setVintage] = useState<string | null>("2019");
  const [month, setMonth] = useState(VALUE.length - 1);
  const [year, setYear] = useState(2026);
  const [replay, setReplay] = useState(0);

  const regionRow = REGIONS.find((r) => r.key === region);
  const phaseRow = PHASES.find((p) => p.key === phase);
  const vintageRow = VINTAGES.find((v) => v.key === vintage);
  const total = PHASES.reduce((n, p) => n + p.value, 0);
  const inYear = phaseOf(WINDOW, year);

  return (
    <>
      <div className="border-t border-hairline pb-2 pt-12">
        <p className="eyebrow">Redesign 2.0 · phase 1</p>
        <p className="mt-2 font-display text-display">Design System 2.0</p>
        <p className="mt-3 max-w-prose text-body text-ink-2">
          New tokens and primitives, all opt-in: nothing above this line and no screen of the app
          changed when they arrived. Everything shown is made up.
        </p>
      </div>

      <Block
        title="Radius and elevation"
        note="Six radii, each with one job. Four levels of depth; on Noir depth is a hairline of light, not a shadow."
      >
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {RADII.map(([name, px, cls, use]) => (
            <div key={name}>
              <div className={`h-16 border border-hairline bg-surface ${cls}`} />
              <p className="mt-2 text-small font-medium">
                {name} <span className="font-normal text-ink-3">{px}</span>
              </p>
              <p className="text-caption text-ink-3">{use}</p>
            </div>
          ))}
        </div>
        <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
          {ELEVATIONS.map(([name, use, cls]) => (
            <div key={name}>
              <div className={`h-20 rounded-card bg-surface ${cls}`} />
              <p className="mt-3 text-small font-medium">{name}</p>
              <p className="text-caption text-ink-3">{use}</p>
            </div>
          ))}
        </div>
      </Block>

      <Block
        title="Type and spacing"
        note="Two utilities for what was written out by hand everywhere, one new size, and space with a name."
      >
        <p className="eyebrow">Eyebrow · tonight</p>
        <p className="figure mt-2 text-display">
          1,248 <span className="text-small tracking-normal text-ink-2">bottles · figure</span>
        </p>
        <p className="mt-2 text-micro text-ink-3">
          Micro 11/14: an axis tick, a badge. Never a sentence.
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {(
            [
              ["card-sm", "16", "p-card-sm"],
              ["card", "20", "p-card"],
              ["card-lg", "24", "p-card-lg"],
            ] as const
          ).map(([name, px, cls]) => (
            <div key={name} className={`rounded-card bg-accent/10 ${cls}`}>
              <div className="rounded-chip bg-surface px-3 py-2 text-small">
                {name} <span className="text-ink-3">{px}</span>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-small text-ink-2">
          <code>gutter</code> is the page&apos;s side margin (20, from 768px 32).{" "}
          <code>section</code> is the gap between sections of a page (40, from 768px 56).
        </p>
      </Block>

      <Block
        title="Motion"
        note="Three durations and five meanings: arrive, respond, same object, move, count. Reduced motion takes all of it to nothing."
      >
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ["quick", "150 ms", "a press, a hover, a menu"],
              ["base", "220 ms", "a panel that slides in"],
              ["slow", "420 ms", "a number that counts, a bar that fills"],
            ] as const
          ).map(([name, ms, use]) => (
            // the third ink on a raised tile: the pair that failed in Noir until phase 2a (4.43:1, now 5.30:1).
            // The gallery's accessibility audit keeps it honest in both themes.
            <Card key={name} variant="tile" padding="sm">
              <p className="text-small font-medium">
                {name} <span className="font-normal text-ink-2">{ms}</span>
              </p>
              <p className="text-caption text-ink-3">{use}</p>
            </Card>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-5">
          <Button variant="secondary" size="sm" onClick={() => setReplay((n) => n + 1)}>
            Play again
          </Button>
          <div
            key={`panel-${replay}`}
            className="ds-panel-in rounded-tile bg-raised px-4 py-3 text-small"
          >
            A panel arrives
          </div>
          <span key={`ring-${replay}`} className="relative grid size-12 place-items-center">
            <span
              aria-hidden="true"
              className="ds-ring-out absolute inset-0 rounded-full border-2 border-ready"
            />
            <span className="grid size-9 place-items-center rounded-full bg-ready text-canvas">
              <CheckIcon size={18} strokeWidth={2.25} className="ds-draw" />
            </span>
          </span>
          <span className="text-small text-ink-2">A success that happened once</span>
        </div>
      </Block>

      <Block
        title="Chart colours and tones"
        note="Three series colours per theme, checked for colour-blind separation and contrast. Maturity colours keep their one meaning; the wine tints are decoration, never a series."
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(
            [
              ["chart-1", "First series", "bg-chart-1"],
              ["chart-2", "Second series", "bg-chart-2"],
              ["chart-3", "Third series", "bg-chart-3"],
              ["chart-muted", "Not in focus, empty track", "bg-chart-muted"],
              ["scrim", "Behind a sheet", "bg-scrim"],
            ] as const
          ).map(([name, role, cls]) => (
            <div key={name} className="overflow-hidden rounded-card border border-hairline">
              <div className={`h-12 ${cls}`} />
              <div className="bg-surface p-2.5">
                <p className="text-small font-medium">{name}</p>
                <p className="text-caption text-ink-3">{role}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <StatusPill tone="info">Info</StatusPill>
          <StatusPill tone="success">Success</StatusPill>
          <StatusPill tone="warning">Warning</StatusPill>
          <StatusPill tone="danger">Danger</StatusPill>
        </div>
      </Block>

      <Block
        title="Cards"
        note="One card instead of the same recipe written by hand in 83 places. Elevation is a choice, not an extra class."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <p className="text-small text-ink-2">plain · raised</p>
            <p className="mt-1 font-display text-title">The default card</p>
          </Card>
          <Card elevation="flat">
            <p className="text-small text-ink-2">plain · flat</p>
            <p className="mt-1 font-display text-title">Inside a busy page</p>
          </Card>
          <button
            type="button"
            className={cardStyles({ interactive: true, className: "text-left" })}
            onClick={() => toast.show("Opened")}
          >
            <p className="text-small text-ink-2">plain · interactive</p>
            <p className="mt-1 font-display text-title">Press me</p>
          </button>
          <Card elevation="floating">
            <p className="text-small text-ink-2">plain · floating</p>
            <p className="mt-1 font-display text-title">Picked up</p>
          </Card>
          <Card variant="hero" padding="lg">
            <p className="text-caption font-medium uppercase tracking-[0.14em] text-hero-gold">
              hero
            </p>
            <p className="mt-1 font-display text-headline">One per screen</p>
          </Card>
          <div className="grid gap-4">
            <Card variant="tile" padding="sm">
              <p className="text-small text-ink-2">tile</p>
              <p className="text-body">A quieter block inside a card or a sheet</p>
            </Card>
            <Card variant="ghost" padding="sm">
              <p className="text-small text-ink-2">ghost</p>
              <p className="text-body">An empty place that asks to be filled</p>
            </Card>
          </div>
        </div>
      </Block>

      <Block
        title="Section headers"
        note="A real heading with room for one action, a count and a line of context."
      >
        <div className="flex flex-col gap-6">
          <SectionHeader
            eyebrow="Tonight"
            title="Ready to open"
            count={12}
            action={
              <Button variant="ghost" size="sm">
                See all
              </Button>
            }
          />
          <SectionHeader
            as="h3"
            title="Wijnen die deze maand hun hoogtepunt bereiken"
            description="A long Dutch title wraps in balance, and the action stays where the thumb is."
            action={
              <Button variant="tonal" size="sm">
                Bekijk
              </Button>
            }
          />
        </div>
      </Block>

      <Block
        title="Status pills and banners"
        note="The word carries the meaning; the colour only repeats it. A banner speaks once, politely, unless it is urgent."
      >
        <div className="flex flex-wrap gap-2">
          <StatusPill>Neutral</StatusPill>
          <StatusPill tone="accent">New</StatusPill>
          <StatusPill tone="young">Still young</StatusPill>
          <StatusPill tone="ready">Drink now</StatusPill>
          <StatusPill tone="peak">At its best</StatusPill>
          <StatusPill tone="fading">Fading</StatusPill>
          <StatusPill tone="ready" size="md">
            Drink now · medium
          </StatusPill>
          <StatusPill dot={false}>No dot</StatusPill>
        </div>
        <div className="mt-5 grid gap-3">
          {banner ? (
            <Banner
              tone="info"
              title="Three bottles have no place yet"
              dismissLabel="Dismiss"
              onDismiss={() => setBanner(false)}
              action={
                <Button variant="secondary" size="sm">
                  Give them a place
                </Button>
              }
            >
              Put them in a rack and you will find them again.
            </Banner>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => setBanner(true)}
            >
              Show the banner again
            </Button>
          )}
          <Banner tone="success" title="Saved to your cellar" />
          <Banner tone="warning" title="Two wines are past their best">
            Open them soon.
          </Banner>
          <Banner tone="danger" title="We could not save your note" urgent>
            Your text is still here. Try again in a moment.
          </Banner>
          <Banner title="Works without a connection">
            What you add now is sent when you are back online.
          </Banner>
        </div>
      </Block>

      <Block
        title="Stat tiles"
        note="A number that leads: the sans with proportional digits, a unit, and what changed. A changed number rolls to its new value; it never counts up from nothing to look busy."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <StatTile
            size="lg"
            label="Bottles in your cellar"
            value={<RollingNumber value={bottles} locale="en" />}
            delta={{ text: "+6", direction: "up", period: "this month" }}
            aside={<Sparkline values={[62, 64, 70, 69, 74, 80, bottles]} />}
          />
          <div className="grid gap-4">
            <StatTile
              label="Estimated value"
              value={<RollingNumber value={bottles * 47} format={euro} />}
              hint="From the prices you entered"
            />
            <StatTile
              label="Past their best"
              value="2"
              unit="wines"
              delta={{ text: "−1", direction: "down", period: "since last week", good: true }}
            />
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setBottles((n) => n + 1)}>
            Add a bottle
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setBottles((n) => Math.max(0, n - 12))}
          >
            Open a case
          </Button>
        </div>
      </Block>

      <Block
        title="Progress"
        note="Only for something that is counted or measured. There is no bar that moves on its own: waiting is a skeleton or a spinner, never invented progress."
      >
        <div className="grid items-center gap-6 sm:grid-cols-[1fr_auto]">
          <div className="grid gap-4">
            <ProgressBar caption label="Rack A" value={38} max={48} valueText="38 of 48 places" />
            <ProgressBar
              caption
              label="Rack B"
              value={12}
              max={36}
              valueText="12 of 36 places"
              tone="ready"
              size="sm"
            />
            <ProgressBar
              caption
              label="Wine fridge"
              value={18}
              max={18}
              valueText="Full"
              tone="peak"
              size="sm"
            />
          </div>
          <ProgressRing
            label="Cellar filled"
            value={68}
            max={102}
            valueText="68 of 102 places"
            size={104}
          >
            <span className="figure text-title">67%</span>
          </ProgressRing>
        </div>
        <ProgressSteps
          className="mt-6"
          label="Adding a bottle"
          steps={["Photo", "Check", "Place"]}
          current={1}
        />
      </Block>

      <Block title="Timeline" note="What happened to a bottle, newest first, grouped by when.">
        <Timeline label="History of this bottle">
          <TimelineGroup title="This year">
            <TimelineItem
              tone="accent"
              title="Opened one bottle"
              meta="14 March · with Sunday roast"
            >
              &ldquo;Cedar and blackcurrant; softer than last time.&rdquo;
            </TimelineItem>
            <TimelineItem
              title="Moved to Rack A, row 3"
              meta="2 February"
              marker={
                <span className="grid size-8 place-items-center rounded-full bg-raised text-ink-2">
                  <PinIcon size={16} />
                </span>
              }
            />
          </TimelineGroup>
          <TimelineGroup title="Earlier">
            <TimelineItem tone="ready" title="Entered its drinking window" meta="2025" />
            <TimelineItem title="Added six bottles" meta="November 2022 · € 34 each" />
          </TimelineGroup>
        </Timeline>
      </Block>

      <Block
        title="Filter chips"
        note="One tab stop; arrow keys move along the row. Counts say what a filter will give before it is pressed."
      >
        <ChipGroup<WineType>
          label="Wine type"
          multiple
          clearLabel="All"
          value={types}
          onChange={setTypes}
          options={[
            { value: "red", label: "Red", count: 48 },
            { value: "white", label: "White", count: 21 },
            { value: "rose", label: "Rosé", count: 6 },
            { value: "sparkling", label: "Sparkling", count: 11 },
          ]}
        />
        <ChipGroup
          className="mt-4"
          label="Sort"
          layout="wrap"
          value={sort}
          onChange={setSort}
          options={[
            { value: "recent", label: "Recently added" },
            { value: "drink", label: "Drink first" },
            { value: "vintage", label: "Vintage" },
            { value: "value", label: "Value" },
          ]}
        />
      </Block>

      <Block
        title="Menu and tooltip"
        note="Both on the browser's own popover: above sheets without a z-index, closed by Escape or a tap outside. A tooltip only repeats what is already named; it never holds the only copy of anything."
      >
        <div className="flex flex-wrap items-center gap-4">
          <Menu
            label="More actions"
            align="start"
            triggerClassName={buttonStyles({ variant: "secondary", size: "icon" })}
            items={[
              {
                key: "share",
                label: "Share",
                icon: <ShareIcon size={18} />,
                onSelect: () => toast.show("Shared"),
              },
              {
                key: "copy",
                label: "Duplicate",
                icon: <CopyIcon size={18} />,
                onSelect: () => toast.show("Duplicated"),
              },
              {
                key: "move",
                label: "Move to another rack",
                icon: <PinIcon size={18} />,
                onSelect: () => {},
                disabled: true,
              },
              { key: "remove", label: "Remove", tone: "danger", onSelect: () => setConfirm(true) },
            ]}
          >
            <DotsIcon />
          </Menu>
          <Tooltip content="Add to favourites">
            <button
              type="button"
              aria-label="Favourite"
              className={buttonStyles({ variant: "secondary", size: "icon" })}
            >
              <HeartIcon />
            </button>
          </Tooltip>
          <Tooltip content="From the prices you entered, not a market price">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-small text-ink-2 underline decoration-dotted underline-offset-4"
            >
              <InfoIcon size={16} />
              How is this estimated?
            </button>
          </Tooltip>
        </div>
      </Block>

      <Block
        title="Extended primitives"
        note="Existing primitives with something new, each behind a prop or a variant that nothing uses yet."
      >
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="tonal">Tonal</Button>
          <Button variant="tonal" size="sm">
            Tonal small
          </Button>
          <Button size="icon" aria-label="Scan a bottle">
            <CameraIcon />
          </Button>
          <Button variant="secondary" size="icon" aria-label="Bottles">
            <BottleIcon />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="More">
            <DotsIcon size={20} />
          </Button>
        </div>
        <div className="mt-5 rounded-card border border-hairline px-5">
          <PageHeader
            compact
            eyebrow="Compact header"
            title="Wijnkelder"
            subtitle="Content starts higher on a list or a chat."
            actions={
              <Button variant="tonal" size="sm">
                Filter
              </Button>
            }
          />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={() => setFooterSheet(true)}>
            Sheet with a fixed footer
          </Button>
          <Button variant="secondary" onClick={() => setConfirm(true)}>
            Ask to confirm
          </Button>
        </div>
        <div className="mt-5">
          <p className="text-small text-ink-2">Stars with the keys 1 to 5 (opt-in)</p>
          <StarsInput
            digitKeys
            label="Your rating"
            value={rating}
            onChange={setRating}
            optionLabel={(score) => `${(score / 2).toFixed(1)} stars`}
            emptyLabel="Not rated"
          />
        </div>
        <Sheet
          open={footerSheet}
          onClose={() => setFooterSheet(false)}
          title="Tasting note"
          description="The action stays in reach while the text scrolls."
          footer={
            <Button size="lg" block onClick={() => setFooterSheet(false)}>
              Save note
            </Button>
          }
        >
          <div className="flex flex-col gap-3 py-2 text-body text-ink-2">
            {Array.from({ length: 8 }, (_, i) => (
              <p key={i}>
                Dark fruit, cedar and a little graphite. Firm but ripe tannins, with enough
                freshness to carry a long finish.
              </p>
            ))}
          </div>
        </Sheet>
        <ConfirmSheet
          open={confirm}
          onClose={() => setConfirm(false)}
          title="Remove this wine?"
          body="Its six bottles, notes and ratings go with it. This cannot be undone."
          confirmLabel="Remove wine"
          onConfirm={() => {
            setConfirm(false);
            toast.show("Removed");
          }}
        />
      </Block>

      <Block
        title="Skeleton presets"
        note="A loading screen in the shape of what is coming, so nothing jumps when it arrives."
      >
        <div className="grid gap-6 sm:grid-cols-2">
          <WineGridSkeleton label="Loading the cellar" count={2} className="md:grid-cols-2" />
          <WineListSkeleton label="Loading the list" count={3} />
          <StatsSkeleton label="Loading insights" />
          <ChatSkeleton label="Loading the conversation" />
        </div>
        <WineDetailSkeleton label="Loading the wine" className="mt-6" />
      </Block>

      <Block
        title="Charts"
        note="Form first: a ranking is bars, parts of a whole are one bar, time is columns or a line. One colour for one series. Every chart says its value in words and has its table one tap away."
      >
        <div className="grid gap-4">
          <Card>
            <ChartFrame
              title="Where your wines come from"
              description="Bottles per region"
              tableLabel="Table"
              readout={
                regionRow
                  ? `${regionRow.label}: ${regionRow.value} bottles`
                  : "86 bottles in 5 groups. Choose a region."
              }
              table={{
                caption: "Bottles per region",
                columns: ["Region", "Bottles"],
                rows: REGIONS.map((r) => [r.label, r.value]),
              }}
            >
              <BarList
                label="Bottles per region"
                rows={REGIONS}
                selected={region}
                onSelect={setRegion}
              />
            </ChartFrame>
          </Card>
          <Card>
            <ChartFrame
              title="Drinking phases"
              description="Share of your bottles"
              tableLabel="Table"
              readout={
                phaseRow
                  ? `${phaseRow.label}: ${phaseRow.value} bottles, ${share(phaseRow.value / total)}`
                  : `${total} bottles in four phases`
              }
              table={{
                caption: "Bottles per drinking phase",
                columns: ["Phase", "Bottles", "Share"],
                rows: PHASES.map((p) => [p.label, p.value, share(p.value / total)]),
              }}
            >
              <SegmentedBar
                label="Bottles per drinking phase"
                segments={PHASES}
                formatShare={share}
                selected={phase}
                onSelect={setPhase}
              />
            </ChartFrame>
          </Card>
          <Card>
            <ChartFrame
              title="Vintages"
              description="Bottles per harvest year"
              tableLabel="Table"
              readout={
                vintageRow ? `${vintageRow.label}: ${vintageRow.value} bottles` : "Choose a year"
              }
              table={{
                caption: "Bottles per vintage",
                columns: ["Vintage", "Bottles"],
                rows: VINTAGES.map((v) => [v.label, v.value]),
              }}
            >
              <ColumnChart
                label="Bottles per vintage"
                columns={VINTAGES}
                describe={(c) => `${c.label}: ${c.value} bottles`}
                selected={vintage}
                onSelect={setVintage}
              />
            </ChartFrame>
          </Card>
          <Card>
            <ChartFrame
              title="Estimated value"
              description="From the prices you entered"
              tableLabel="Table"
              readout={`${VALUE[month]!.label}: ${euro(VALUE[month]!.value)}`}
              table={{
                caption: "Estimated value per month",
                columns: ["Month", "Value"],
                rows: VALUE.map((p) => [p.label, euro(p.value)]),
              }}
            >
              <LineChart
                label="Estimated value per month"
                points={VALUE}
                format={euro}
                selected={month}
                onSelect={setMonth}
              />
            </ChartFrame>
          </Card>
        </div>
      </Block>

      <Block
        title="Wine charts"
        note="Two pictures that belong to wine: when to drink it and how it tastes. Both say everything in words as well."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <ChartFrame
              title="Drinking window"
              description="Slide to look ahead"
              tableLabel="Table"
              readout={`${year}: ${inYear ? inYear.label : "outside the window"}`}
              table={{
                caption: "Drinking window",
                columns: ["Phase", "From", "To"],
                rows: WINDOW.map((p) => [p.label, p.from, p.to]),
              }}
            >
              <DrinkWindow
                label="Year to look at"
                phases={WINDOW}
                now={2026}
                nowLabel="Now"
                year={year}
                onYearChange={setYear}
              />
            </ChartFrame>
          </Card>
          <Card>
            <ChartFrame
              title="Taste profile"
              description="From your own tasting notes, 1 to 5"
              tableLabel="Table"
              table={{
                caption: "Taste profile",
                columns: ["Trait", "Score (1 to 5)"],
                rows: TASTE.map((a) => [a.label, a.value]),
              }}
            >
              <TasteRadar
                label="Taste profile"
                axes={TASTE}
                max={5}
                describe={(a) => `${a.label} ${a.value} of 5`}
                size={240}
                className="mx-auto"
              />
            </ChartFrame>
          </Card>
        </div>
      </Block>
    </>
  );
}
