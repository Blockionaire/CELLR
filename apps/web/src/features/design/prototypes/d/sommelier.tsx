"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { Disclosure } from "@/ui/disclosure";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CameraIcon,
  ChevronRightIcon,
  PinIcon,
  SommelierIcon,
} from "@/ui/icons";
import { Skeleton } from "@/ui/skeleton";
import { type Phase, type ProtoWine } from "../data";
import { ProtoPicture, wineHref } from "../parts";
import { useProtoStore } from "../store";
import { PHASE_WORDS, PHASE_DOT, PhaseLine, ProtoPortrait } from "./bits";

/**
 * The Sommelier, raised (Phase 1d). The direction of Phase 1c stays (a recommendation is a card with the bottle and
 * the facts); what is added: a welcome that already knows the cellar, an answer with a clear order (verdict, words,
 * the bottle, alternatives, why, what next), a composer that stays docked, and a waiting state that claims nothing.
 *
 * ONLY WHAT THE REAL ANSWER CARRIES is drawn. Each part below names the field of `SommelierAnswer` it stands for:
 *   verdict            answer.verdict ("match" | "partial" | "none")
 *   words              answer.text
 *   cards              answer.bottles (count, places, drinkPhase) with their annotations (serving: temperature,
 *                      decanting, glass; from the part "annotate")
 *   why                answer.plan: considered, picks[].pros, setAside[].reason, confidence (in words, never a number)
 *   personal           answer.personal
 *   thumbs             the rating of an answer ("positive" | "negative")
 * There is no match score, no streaming and no acted-out thinking, because the backend has none: an answer arrives
 * whole. THE ANSWERS HERE ARE WRITTEN IN ADVANCE and say so; no model is called.
 */
type Verdict = "match" | "partial";
interface Script {
  key: string;
  question: string;
  /** What in the cellar makes this question worth asking now. */
  context: (c: Counts) => string;
  dot?: Phase;
  verdict: Verdict | null;
  answer: string;
  picks: readonly string[];
  because: Record<string, string>;
  serving: { temp: string; decant: string; glass: string } | null;
  considered: number;
  confidence: "hoog" | "redelijk";
  setAside: ReadonlyArray<{ id: string; reason: string }>;
  followUps: readonly string[];
}
interface Counts {
  fading: number;
  sparkling: number;
  reds: number;
}

const SCRIPTS: readonly Script[] = [
  {
    key: "first",
    question: "Welke fles moet eerst op?",
    context: (c) =>
      c.fading === 1
        ? "1 wijn moet je binnenkort drinken"
        : `${c.fading} wijnen moet je binnenkort drinken`,
    dot: "fading",
    verdict: null,
    answer:
      "Twee wijnen moet je binnenkort drinken. Begin met de rosé: die heeft het kortste venster.",
    picks: ["mas-olivette-2024", "goudhoek-2017"],
    because: {
      "mas-olivette-2024": "Het kortste venster van je kelder",
      "goudhoek-2017": "Heeft nog twee jaar, maar wordt niet beter",
    },
    serving: { temp: "8–10 °C", decant: "Niet nodig", glass: "Wittewijnglas" },
    considered: 12,
    confidence: "hoog",
    setAside: [],
    followUps: ["Wat eet ik erbij?", "Waar ligt hij?"],
  },
  {
    key: "stew",
    question: "Wat past bij stoofvlees?",
    context: (c) => `Uit je ${c.reds} rode wijnen`,
    verdict: "match",
    answer:
      "Bij stoofvlees wil je een rode wijn met stevigte en rijp fruit. Drie flessen in je kelder passen.",
    picks: ["hautes-pierres-2016", "valle-sur-2021", "montelupo-2019"],
    because: {
      "hautes-pierres-2016": "Stevig, rijp fruit, en nu op zijn best",
      "valle-sur-2021": "Vol en fruitig; past ook bij barbecue",
      "montelupo-2019": "Meer zuren: frisser bij een rijke saus",
    },
    serving: { temp: "16–18 °C", decant: "30 minuten", glass: "Bordeauxglas" },
    considered: 5,
    confidence: "hoog",
    setAside: [{ id: "san-lorenzo-2020", reason: "Nog te jong" }],
    followUps: ["Iets lichters", "En bij het dessert?", "Voor zes personen"],
  },
  {
    key: "festive",
    question: "Iets feestelijks als aperitief",
    context: (c) =>
      c.sparkling === 1
        ? "Je hebt 1 mousserende wijn"
        : `Je hebt ${c.sparkling} mousserende wijnen`,
    verdict: "match",
    answer: "Je hebt één mousserende wijn, en die is nu op zijn best.",
    picks: ["belle-rive-2018", "sonnenhang-2022"],
    because: {
      "belle-rive-2018": "Droog en fris: opent de eetlust",
      "sonnenhang-2022": "Zonder bubbels, wel licht en fris",
    },
    serving: { temp: "6–8 °C", decant: "Niet nodig", glass: "Tulpglas" },
    considered: 4,
    confidence: "redelijk",
    setAside: [],
    followUps: ["Wat serveer ik erbij?", "Is één fles genoeg voor vier?"],
  },
];

const VERDICT: Record<Verdict, string> = { match: "Goede match", partial: "Kan ermee door" };

type Turn =
  | { id: number; from: "you"; text: string }
  | { id: number; from: "sommelier"; script: Script; rating: "positive" | "negative" | null }
  | { id: number; from: "waiting" }
  | { id: number; from: "notice"; text: string };

const WAIT_MS = 1200;

export function SommelierPrototype1d() {
  const { wines } = useProtoStore();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [taste, setTaste] = useState(true);
  const [away, setAway] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  // "to the latest" shows only while the end of the conversation is out of sight
  useEffect(() => {
    if (!end.current) return;
    const seen = new IntersectionObserver(([e]) => setAway(e ? !e.isIntersecting : false), {
      rootMargin: "0px 0px -120px 0px",
    });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, []);

  const counts: Counts = {
    fading: wines.filter((w) => w.bottles > 0 && w.phase === "fading").length,
    sparkling: wines.filter((w) => w.bottles > 0 && w.type === "sparkling").length,
    reds: wines.filter((w) => w.bottles > 0 && w.type === "red").length,
  };
  const waiting = turns.some((t) => t.from === "waiting");
  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** A new question starts at the top of the screen, so its answer is read from the beginning. */
  const showFrom = (id: number) =>
    requestAnimationFrame(() =>
      list.current
        ?.querySelector(`[data-turn="${id}"]`)
        ?.scrollIntoView({ block: "start", behavior: calm() ? "auto" : "smooth" }),
    );

  const ask = (script: Script) => {
    if (waiting) return;
    const id = turns.length + 1;
    setTurns((all) => [
      ...all,
      { id, from: "you", text: script.question },
      { id: id + 1, from: "waiting" },
    ]);
    showFrom(id);
    timer.current = setTimeout(
      () =>
        setTurns((all) =>
          all.map((t) =>
            t.from === "waiting" ? { id: t.id, from: "sommelier", script, rating: null } : t,
          ),
        ),
      WAIT_MS,
    );
  };
  const send = (text: string) => {
    const said = text.trim();
    if (!said || waiting) return;
    setDraft("");
    const known = SCRIPTS.find((s) => s.question.toLowerCase() === said.toLowerCase());
    if (known) return ask(known);
    const id = turns.length + 1;
    setTurns((all) => [
      ...all,
      { id, from: "you", text: said },
      {
        id: id + 1,
        from: "notice",
        text: "Dit prototype roept geen AI aan, dus op een eigen vraag komt geen antwoord. Kies een van de voorbeeldvragen om de vorm van een antwoord te zien.",
      },
    ]);
    showFrom(id);
  };
  const rate = (id: number, rating: "positive" | "negative") =>
    setTurns((all) =>
      all.map((t) =>
        t.id === id && t.from === "sommelier"
          ? { ...t, rating: t.rating === rating ? null : rating }
          : t,
      ),
    );

  const asked = new Set(turns.flatMap((t) => (t.from === "sommelier" ? [t.script.key] : [])));
  const left = SCRIPTS.filter((s) => !asked.has(s.key));
  const byId = (id: string) => wines.find((w) => w.id === id);

  return (
    <div className="flex flex-1 flex-col">
      <div ref={list} className="flex-1 px-gutter">
        {turns.length === 0 ? (
          // the welcome: it already knows the cellar, and offers what is worth asking now
          <div className="pt-8">
            <span className="grid size-12 place-items-center rounded-full bg-accent/10 text-accent-fg">
              <SommelierIcon size={24} />
            </span>
            <h1 className="mt-4 font-display text-display leading-[1.02] text-balance">
              Goedenavond, Sam.
              <span className="block text-ink-2">Waar heb je zin in?</span>
            </h1>
            <ul className="mt-6 flex flex-col gap-2.5">
              {SCRIPTS.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => ask(s)}
                    className="group flex w-full items-center gap-3 rounded-[20px] bg-surface px-4 py-3.5 text-left shadow-raised ring-1 ring-hairline transition-transform duration-quick active:scale-[0.99]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-title leading-tight">
                        {s.question}
                      </span>
                      <span className="mt-1 flex items-center gap-1.5 text-caption text-ink-2">
                        {s.dot && (
                          <span
                            aria-hidden="true"
                            className={cn("size-1.5 rounded-full", PHASE_DOT[s.dot])}
                          />
                        )}
                        {s.context(counts)}
                      </span>
                    </span>
                    <ChevronRightIcon
                      size={18}
                      className="shrink-0 text-ink-2 transition-transform duration-quick group-hover:translate-x-0.5"
                    />
                  </button>
                </li>
              ))}
            </ul>
            <Link
              href="/design/prototypes/scan"
              className="mt-4 flex items-center gap-3 px-1 py-2 text-small text-ink-2"
            >
              <CameraIcon size={18} className="shrink-0 text-accent-fg" />
              <span className="min-w-0 flex-1">
                <span className="font-medium text-ink">Koopcheck</span> · fotografeer een fles in de
                winkel
              </span>
              <ChevronRightIcon size={16} className="shrink-0" />
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-6 pb-4 pt-5">
            {turns.map((turn) =>
              turn.from === "you" ? (
                <p
                  key={turn.id}
                  data-turn={turn.id}
                  className="ml-auto max-w-[85%] scroll-mt-4 rounded-[22px] rounded-br-[6px] bg-accent px-4 py-2.5 text-body text-accent-ink"
                >
                  <span className="sr-only">Jij: </span>
                  {turn.text}
                </p>
              ) : turn.from === "waiting" ? (
                <div key={turn.id} role="status" className="flex flex-col gap-3">
                  <p className="flex items-center gap-2 text-small text-ink-2">
                    <SommelierIcon size={18} className="text-accent-fg" />
                    De sommelier kijkt in je kelder…
                  </p>
                  <Skeleton className="h-4 w-11/12" />
                  <Skeleton className="h-4 w-3/5" />
                  <Skeleton className="h-36 w-full rounded-card" />
                </div>
              ) : turn.from === "notice" ? (
                <p key={turn.id} className="rounded-tile bg-raised px-4 py-3 text-small text-ink-2">
                  {turn.text}
                </p>
              ) : (
                <Answer
                  key={turn.id}
                  script={turn.script}
                  byId={byId}
                  personal={taste}
                  rating={turn.rating}
                  onRate={(r) => rate(turn.id, r)}
                  onFollowUp={send}
                />
              ),
            )}
            {!waiting && left.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {left.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => ask(s)}
                    className="inline-flex h-9 items-center rounded-full border border-hairline px-3.5 text-small text-ink transition-colors duration-quick hover:bg-raised"
                  >
                    {s.question}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div ref={end} />
      </div>

      {/* the composer: docked above the tab bar, always where the thumb is */}
      <div className="sticky bottom-[calc(var(--nav-height)+0.5rem)] z-20 px-3 pt-2">
        {away && turns.length > 0 && (
          <button
            type="button"
            onClick={() =>
              end.current?.scrollIntoView({ block: "end", behavior: calm() ? "auto" : "smooth" })
            }
            className="absolute -top-9 left-1/2 inline-flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full bg-surface px-3.5 text-caption font-medium text-ink shadow-floating ring-1 ring-hairline"
          >
            <ArrowDownIcon size={14} />
            Naar het laatste
          </button>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
          className="rounded-[26px] bg-surface p-1.5 shadow-floating ring-1 ring-hairline focus-within:ring-2 focus-within:ring-focus"
        >
          <label htmlFor="ask" className="sr-only">
            Vraag iets over je kelder
          </label>
          <textarea
            id="ask"
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(draft);
              }
            }}
            placeholder="Vraag iets over je kelder…"
            className="field-sizing-content block max-h-32 min-h-10 w-full resize-none bg-transparent px-3 py-2 text-body text-ink outline-none placeholder:text-ink-3"
          />
          <div className="flex items-center justify-between gap-2 pl-1">
            <button
              type="button"
              role="switch"
              aria-checked={taste}
              onClick={() => setTaste((on) => !on)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-caption font-medium transition-colors duration-quick",
                taste ? "bg-accent/10 text-accent-fg" : "text-ink-2 hover:bg-raised",
              )}
            >
              <span
                aria-hidden="true"
                className={cn("size-1.5 rounded-full", taste ? "bg-accent-fg" : "bg-ink/30")}
              />
              Mijn smaak gebruiken
            </button>
            <button
              type="submit"
              aria-label="Verstuur"
              disabled={!draft.trim() || waiting}
              className={buttonStyles({ size: "icon-sm", className: "size-10" })}
            >
              <ArrowUpIcon size={18} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Answer({
  script,
  byId,
  personal,
  rating,
  onRate,
  onFollowUp,
}: {
  script: Script;
  byId: (id: string) => ProtoWine | undefined;
  personal: boolean;
  rating: "positive" | "negative" | null;
  onRate: (r: "positive" | "negative") => void;
  onFollowUp: (text: string) => void;
}) {
  const picks = script.picks
    .map(byId)
    .filter((w): w is ProtoWine => w !== undefined && w.bottles > 0);
  const [first, ...others] = picks;
  return (
    <article aria-label="Antwoord van de sommelier" className="ds-panel-in flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-2 text-small font-medium text-ink">
          <SommelierIcon size={18} className="text-accent-fg" />
          Sommelier
        </span>
        {script.verdict && (
          <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-ready-bg px-2.5 text-caption font-medium text-ready-ink">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-ready" />
            {VERDICT[script.verdict]}
          </span>
        )}
        {personal && <span className="text-caption text-ink-2">Met jouw smaak</span>}
      </header>
      <p className="text-body leading-relaxed text-ink text-pretty">{script.answer}</p>
      <p data-prototype-chrome className="-mt-2 text-caption text-ink-2">
        Dit antwoord is vooraf geschreven, geen AI-aanroep.
      </p>

      {first && (
        // the recommendation: the bottle itself, where it lies, how to serve it, and the one thing to do
        <div className="relative overflow-hidden rounded-card bg-surface shadow-raised ring-1 ring-hairline">
          <div className="flex items-end gap-3 px-4 pt-4">
            <ProtoPortrait wine={first} className="h-40 w-[5.5rem] shrink-0" />
            <div className="min-w-0 flex-1 pb-3">
              <p className="text-micro font-semibold uppercase tracking-[0.16em] text-accent-fg">
                Mijn keuze
              </p>
              <p className="mt-1.5 truncate text-micro font-medium uppercase tracking-[0.12em] text-bronze">
                {first.producer}
              </p>
              <h3 className="mt-0.5 line-clamp-3 font-display text-[1.5rem] leading-[1.08]">
                <Link href={wineHref(first.id)} className="after:absolute after:inset-0">
                  {first.name}
                </Link>
              </h3>
              <p className="mt-1 text-small text-ink-2">
                <span className="tnum">{first.year}</span> · {first.region}
              </p>
            </div>
          </div>
          <p className="mx-4 border-t border-hairline py-3 text-small text-ink">
            {script.because[first.id]}
          </p>
          <p className="mx-4 flex flex-wrap items-center gap-x-4 gap-y-1 pb-3 text-caption text-ink-2">
            <PhaseLine phase={first.phase} />
            <span className="inline-flex items-center gap-1">
              <PinIcon size={12} className="text-bronze" />
              {first.place ? first.place.rack : "Nog geen plek"}
            </span>
            <span className="tnum">
              {first.bottles === 1 ? "1 fles" : `${first.bottles} flessen`}
            </span>
          </p>
          {script.serving && (
            <dl className="mx-4 grid grid-cols-3 divide-x divide-hairline border-t border-hairline py-3 text-center">
              {(
                [
                  ["Serveren", script.serving.temp],
                  ["Karaf", script.serving.decant],
                  ["Glas", script.serving.glass],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex min-w-0 flex-col-reverse gap-0.5 px-1">
                  <dt className="text-micro font-medium uppercase tracking-[0.12em] text-ink-2">
                    {label}
                  </dt>
                  <dd className="truncate text-small font-medium tnum">{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="relative z-10 px-4 pb-4">
            <Link href={wineHref(first.id)} className={buttonStyles({ block: true })}>
              Neem deze fles
              <ChevronRightIcon size={16} />
            </Link>
          </div>
        </div>
      )}

      {others.length > 0 && (
        <section aria-label="Ook goed">
          <h3 className="eyebrow">Ook goed</h3>
          <ul className="scrollbar-none relative -mx-gutter mt-2 flex snap-x scroll-px-gutter gap-2.5 overflow-x-auto px-gutter pb-1">
            {others.map((wine) => (
              <li key={wine.id} className="w-[15.5rem] shrink-0 snap-start">
                <Link
                  href={wineHref(wine.id)}
                  className="flex h-full items-center gap-3 rounded-[18px] bg-surface p-2.5 pr-3 shadow-raised ring-1 ring-hairline"
                >
                  <ProtoPicture
                    wine={wine}
                    className="h-[5.5rem] w-16 shrink-0 rounded-[12px]"
                    bottleClassName="h-[86%]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-display text-[1.0625rem] leading-[1.12]">
                      {wine.name}
                    </span>
                    <span className="mt-0.5 block text-caption text-ink-2 tnum">{wine.year}</span>
                    <span className="mt-1 line-clamp-2 text-caption text-ink-2">
                      {script.because[wine.id]}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Disclosure
        summary={<span className="text-small font-medium text-ink">Waarom deze keuze</span>}
        className="rounded-tile bg-raised/60 px-4"
        buttonClassName="h-12"
        panelClassName="pb-4"
      >
        <ul className="flex flex-col gap-2 text-small text-ink-2">
          <li>
            <span className="font-medium text-ink tnum">{script.considered}</span>{" "}
            {script.considered === 1 ? "wijn" : "wijnen"} uit je kelder bekeken.
          </li>
          {picks.map((w) => (
            <li key={w.id}>
              <span className="font-medium text-ink">{w.name}:</span>{" "}
              {script.because[w.id]?.toLowerCase()}; {PHASE_WORDS[w.phase].toLowerCase()}.
            </li>
          ))}
          {script.setAside.map((s) => {
            const w = byId(s.id);
            return w ? (
              <li key={s.id}>
                <span className="font-medium text-ink">Niet gekozen, {w.name}:</span>{" "}
                {s.reason.toLowerCase()}.
              </li>
            ) : null;
          })}
          <li>Zekerheid: {script.confidence}.</li>
        </ul>
      </Disclosure>

      <div className="flex flex-wrap items-center gap-2">
        {script.followUps.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => onFollowUp(f)}
            className="inline-flex h-9 items-center rounded-full bg-accent/10 px-3.5 text-small font-medium text-accent-fg"
          >
            {f}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-1">
          {(
            [
              [
                "positive",
                "Goed antwoord",
                "M7 11v9H4v-9h3Zm0 0 4-8c1.5 0 2.5 1 2.5 2.5V9h5a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.3 20H7",
              ],
              [
                "negative",
                "Geen goed antwoord",
                "M17 13V4h3v9h-3Zm0 0-4 8c-1.5 0-2.5-1-2.5-2.5V15h-5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.7 4H17",
              ],
            ] as const
          ).map(([key, label, d]) => (
            <button
              key={key}
              type="button"
              aria-label={label}
              aria-pressed={rating === key}
              onClick={() => onRate(key)}
              className={cn(
                "grid size-9 place-items-center rounded-full transition-colors duration-quick",
                rating === key ? "bg-accent/10 text-accent-fg" : "text-ink-2 hover:bg-raised",
              )}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={d} />
              </svg>
            </button>
          ))}
        </span>
      </div>
    </article>
  );
}
