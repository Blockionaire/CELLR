"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, buttonStyles } from "@/ui/button";
import { Card, cardStyles } from "@/ui/card";
import { Chip } from "@/ui/chip";
import { cn } from "@/ui/cn";
import { Disclosure } from "@/ui/disclosure";
import {
  ArrowUpIcon,
  BottleIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  SparkIcon,
  type IconProps,
} from "@/ui/icons";
import { PageHeader } from "@/ui/page-header";
import { ChatSkeleton } from "@/ui/skeletons";
import { StatusPill } from "@/ui/status-pill";
import { Textarea } from "@/ui/textarea";
import { useToast } from "@/ui/toast";
import { totalBottles, windowLine, type ProtoWine } from "./data";
import { PhasePill, ProtoPicture, wineHref } from "./parts";
import { PrototypeControl, PrototypeStateButton } from "./shell";
import { useProtoStore } from "./store";

/**
 * Prototype of the Sommelier (Redesign 2.0, phase 1c; fictional data). A recommendation is a card with the bottle,
 * the reasons as facts from the person's own cellar, and what to do next. The answers here are WRITTEN IN ADVANCE and
 * say so: no model is called, nothing is typed out letter by letter and no thinking is acted out.
 */
interface Script {
  key: string;
  question: string;
  /** Under the question on the opening screen: what the sommelier looks at for it. */
  looksAt: string;
  Icon: (p: IconProps) => ReactNode;
  /** One or two plain sentences; the cards carry the rest. */
  answer: string;
  /** Wine ids: the first is the recommendation, the others the alternatives. */
  picks: readonly string[];
  /** The fact that made each pick fit this question. */
  because: Record<string, string>;
}

const SCRIPTS: readonly Script[] = [
  {
    key: "stew",
    question: "Wat past bij stoofvlees?",
    looksAt: "Kijkt naar wat er bij je flessen past",
    Icon: BottleIcon,
    answer:
      "Bij stoofvlees wil je een rode wijn met stevigte en rijp fruit. Drie flessen in je kelder passen.",
    picks: ["hautes-pierres-2016", "valle-sur-2021", "montelupo-2019"],
    because: {
      "hautes-pierres-2016": "Past bij: stoofvlees (staat op de wijnpagina)",
      "valle-sur-2021": "Past bij: stoofvlees, barbecue",
      "montelupo-2019": "Past bij: stoofvlees, pasta met ragù",
    },
  },
  {
    key: "first",
    question: "Welke fles moet eerst op?",
    looksAt: "Kijkt naar de drinkvensters in je kelder",
    Icon: ClockIcon,
    answer:
      "Twee wijnen zijn over hun hoogtepunt. Begin met de rosé: die heeft het kortste venster.",
    picks: ["mas-olivette-2024", "goudhoek-2017"],
    because: {
      "mas-olivette-2024": "Het kortste venster van je kelder",
      "goudhoek-2017": "Heeft nog twee jaar, maar wordt niet beter",
    },
  },
  {
    key: "festive",
    question: "Iets feestelijks als aperitief",
    looksAt: "Kijkt naar mousserend en fris wit",
    Icon: SparkIcon,
    answer: "Je hebt één mousserende wijn, en die is nu op zijn best.",
    picks: ["belle-rive-2018", "sonnenhang-2022"],
    because: {
      "belle-rive-2018": "Past bij: aperitief, oesters",
      "sonnenhang-2022": "Fris en licht; past bij gerookte vis",
    },
  },
];

type Turn =
  | { id: number; from: "you"; text: string }
  | { id: number; from: "sommelier"; script: Script }
  | { id: number; from: "notice"; text: string };

export function SommelierPrototype() {
  const { wines, openBottles } = useProtoStore();
  const toast = useToast();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  // the newest turn comes into view by itself
  useEffect(() => {
    if (turns.length > 0) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns.length]);

  const ask = (script: Script) =>
    setTurns((all) => [
      ...all,
      { id: all.length + 1, from: "you", text: script.question },
      { id: all.length + 2, from: "sommelier", script },
    ]);
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setTurns((all) => [
      ...all,
      { id: all.length + 1, from: "you", text },
      {
        id: all.length + 2,
        from: "notice",
        text: "Dit prototype roept geen AI aan, dus op een eigen vraag komt geen antwoord. Kies een van de voorbeeldvragen om de vorm van een antwoord te zien.",
      },
    ]);
  };
  const asked = new Set(turns.flatMap((t) => (t.from === "sommelier" ? [t.script.key] : [])));
  const left = SCRIPTS.filter((s) => !asked.has(s.key));

  return (
    <div className="flex min-h-[calc(100dvh-var(--nav-height)-4rem)] flex-col lg:min-h-[calc(844px-var(--nav-height)-1.5rem)]">
      <PrototypeControl label="Prototype · staat">
        <PrototypeStateButton active={!waiting} onClick={() => setWaiting(false)}>
          Gesprek
        </PrototypeStateButton>
        <PrototypeStateButton active={waiting} onClick={() => setWaiting(true)}>
          Wachten op antwoord
        </PrototypeStateButton>
      </PrototypeControl>

      <div className="px-gutter">
        <PageHeader
          compact
          title="Sommelier"
          actions={
            <StatusPill tone="accent" dot={false}>
              Kent je {totalBottles(wines)} flessen
            </StatusPill>
          }
        />
      </div>

      <div className="flex flex-1 flex-col gap-4 px-gutter pb-4">
        {turns.length === 0 && !waiting && (
          <div className="pt-2">
            <h2 className="font-display text-headline text-balance">Waar heb je zin in?</h2>
            <p className="mt-1 text-body text-ink-2">
              Vraag wat je opent en waarom. De sommelier kiest alleen uit wat er in je kelder ligt.
            </p>
            <ul aria-label="Voorbeeldvragen" className="mt-6 flex flex-col gap-2">
              {SCRIPTS.map((script) => (
                <li key={script.key}>
                  <button
                    type="button"
                    onClick={() => ask(script)}
                    className={cardStyles({
                      variant: "tile",
                      interactive: true,
                      padding: "none",
                      className: "flex w-full items-center gap-3 px-4 py-3.5 text-left",
                    })}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-accent-fg">
                      <script.Icon size={20} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-ink">{script.question}</span>
                      <span className="block text-small text-ink-2">{script.looksAt}</span>
                    </span>
                    <ChevronRightIcon size={18} className="shrink-0 text-ink-3" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* the waiting state stands alone, so a reviewer sees it without scrolling past earlier answers */}
        {!waiting &&
          turns.map((turn) =>
            turn.from === "you" ? (
              <p
                key={turn.id}
                className="ds-panel-in max-w-[85%] self-end rounded-[20px] rounded-br-chip bg-accent px-4 py-2.5 text-body text-accent-ink"
              >
                <span className="sr-only">Jij: </span>
                {turn.text}
              </p>
            ) : turn.from === "notice" ? (
              <p
                key={turn.id}
                className="ds-panel-in max-w-[92%] rounded-tile border border-dashed border-hairline px-4 py-3 text-small text-ink-2"
              >
                {turn.text}
              </p>
            ) : (
              <Answer
                key={turn.id}
                script={turn.script}
                wines={wines}
                onOpen={(wine) => {
                  openBottles(wine.id, 1);
                  toast.show(`Proost. ${wine.name}: één fles minder.`);
                }}
              />
            ),
          )}

        {waiting && (
          <div>
            <p className="max-w-[85%] justify-self-end rounded-[20px] rounded-br-chip bg-accent px-4 py-2.5 text-body text-accent-ink">
              <span className="sr-only">Jij: </span>
              Wat past bij stoofvlees?
            </p>
            <p className="mt-4 text-small text-ink-2">De sommelier zoekt in je kelder…</p>
            <ChatSkeleton label="Het antwoord wordt opgehaald" className="mt-2" />
            <p className="mt-3 text-caption text-ink-3">
              Zo ziet wachten eruit: de vorm van het antwoord, zonder voortgangsbalk en zonder
              nagespeeld denkproces. De app weet niet hoe lang het duurt.
            </p>
          </div>
        )}
        <div ref={end} />
      </div>

      {/* what to ask next, and the composer, always in reach */}
      <div className="sticky bottom-[calc(var(--nav-height)+0.25rem)] z-20 mt-auto bg-linear-to-t from-canvas from-70% to-transparent px-gutter pb-2 pt-6">
        {!waiting && turns.length > 0 && left.length > 0 && (
          <ul
            aria-label="Voorbeeldvragen"
            className="-mx-gutter mb-2 flex gap-2 overflow-x-auto px-gutter scrollbar-none"
          >
            {left.map((script) => (
              <li key={script.key} className="shrink-0">
                <Chip onClick={() => ask(script)}>{script.question}</Chip>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex items-end gap-2 rounded-[26px] border border-hairline bg-surface p-1.5 shadow-floating"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <Textarea
            label="Vraag iets over je kelder"
            hideLabel
            rows={1}
            placeholder="Vraag iets over je kelder…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            className="min-h-11 flex-1 resize-none border-0 bg-transparent px-3 py-2.5 shadow-none focus-visible:ring-0"
          />
          <Button type="submit" size="icon" aria-label="Verstuur" disabled={!draft.trim()}>
            <ArrowUpIcon />
          </Button>
        </form>
      </div>
    </div>
  );
}

function Answer({
  script,
  wines,
  onOpen,
}: {
  script: Script;
  wines: readonly ProtoWine[];
  onOpen: (wine: ProtoWine) => void;
}) {
  const picks = script.picks.flatMap((id) => wines.find((w) => w.id === id) ?? []);
  const [first, ...others] = picks;
  if (!first) return null;
  return (
    <div className="ds-panel-in flex flex-col gap-3">
      <p className="text-caption text-ink-3">
        <span className="sr-only">Sommelier. </span>Voorbeeldantwoord · vooraf geschreven, geen
        AI-aanroep
      </p>
      <p className="max-w-[95%] text-body">{script.answer}</p>
      <Recommendation wine={first} because={script.because[first.id]} onOpen={onOpen} lead />
      {others.length > 0 && (
        <Disclosure
          summary={others.length === 1 ? "1 alternatief" : `${others.length} alternatieven`}
          className="rounded-card border border-hairline"
          buttonClassName="px-card-sm py-3 text-small font-medium"
          panelClassName="px-2 pb-2"
        >
          <div className="flex flex-col gap-2">
            {others.map((wine) => (
              <Recommendation
                key={wine.id}
                wine={wine}
                because={script.because[wine.id]}
                onOpen={onOpen}
              />
            ))}
          </div>
        </Disclosure>
      )}
    </div>
  );
}

/** One recommended wine: the bottle, why it fits (facts you can check on its page), and what to do. */
function Recommendation({
  wine,
  because,
  onOpen,
  lead = false,
}: {
  wine: ProtoWine;
  because: string | undefined;
  onOpen: (wine: ProtoWine) => void;
  lead?: boolean;
}) {
  const reasons = [
    because,
    windowLine(wine),
    wine.bottles === 0
      ? "Geen flessen meer in je kelder"
      : `${wine.bottles === 1 ? "1 fles" : `${wine.bottles} flessen`}${wine.place ? ` in ${wine.place.rack}, rij ${wine.place.row}` : ", nog zonder plek"}`,
  ].filter((line): line is string => Boolean(line));
  return (
    <Card
      variant={lead ? "plain" : "tile"}
      padding="none"
      elevation={lead ? "floating" : "flat"}
      className="overflow-hidden"
    >
      <div className="flex gap-3 p-3">
        <Link href={wineHref(wine.id)} aria-label={`Bekijk ${wine.name}`} className="shrink-0">
          <ProtoPicture
            wine={wine}
            className={cn("rounded-tile", lead ? "h-36 w-24" : "h-24 w-16")}
            bottleClassName="h-[82%]"
          />
        </Link>
        <div className="min-w-0 flex-1 py-0.5">
          {lead && <p className="eyebrow">Eerste keuze</p>}
          <h3
            className={cn(
              "font-display leading-tight text-balance",
              lead ? "mt-0.5 text-title" : "text-body",
            )}
          >
            {wine.name}
          </h3>
          <p className="truncate text-small text-ink-2">
            {wine.producer} · {wine.year}
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {reasons.map((line) => (
              <li key={line} className="flex items-start gap-1.5 text-small text-ink-2">
                <CheckIcon size={14} strokeWidth={2} className="mt-[3px] shrink-0 text-ready" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
          {!lead && (
            <div className="mt-2">
              <PhasePill phase={wine.phase} />
            </div>
          )}
        </div>
      </div>
      {lead && (
        <div className="flex gap-2 border-t border-hairline p-3">
          <Button size="sm" disabled={wine.bottles === 0} onClick={() => onOpen(wine)}>
            Open deze fles
          </Button>
          <Link
            href={wineHref(wine.id)}
            className={buttonStyles({ variant: "secondary", size: "sm" })}
          >
            Bekijk wijn
          </Link>
        </div>
      )}
    </Card>
  );
}
