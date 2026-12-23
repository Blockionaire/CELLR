"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  pourNeedFor,
  readInteractive,
  type InteractiveAnswer,
  type PourNeed,
  type SommelierAnswer,
  type SommelierBottle,
} from "@cellr/domain";
import { cn } from "@/ui/cn";
import { drinkAdvice } from "../annotation-lines";
import { stockWineName } from "../stock-lines";
import { AnswerActions } from "./answer-actions";
import { DrinkTimeline } from "./drink-timeline";
import { MiniWineCard } from "./mini-wine-card";
import { QuantityPlanner } from "./quantity-planner";
import { ServingCard } from "./serving-card";

/**
 * THE INTERACTIVE DRAWING OF ONE ANSWER (Sommelier Interactive UX 1.0, blueprint §3.5). The Sommelier screen asks
 * here, per answer, whether to draw it with the interactive components: only with the switch `sommelier_interactive`
 * on AND a sound `interactive` part on the answer. Anything else (the switch off, an older kept answer, a plan, a
 * question asked back, a part that does not hold) is drawn by the screen exactly as before; nothing here is reached.
 *
 * Every number shown comes from the part, which the server counted in code. The components make no request: opening
 * a card or (later) moving a slider is local. The screen's conversation is a polite live region, so the containers
 * here are `aria-live="off"` and a change is said once, as one sentence, through one status per card.
 */

/** Where an answer stands in the conversation, as the screen knows it. */
export interface InteractiveTurn {
  /** The latest turn of the conversation. */
  newest: boolean;
  /**
   * The answer that offers "Waarom deze wijn?": the latest of the model's answers with cards (`askableAnswer`), even
   * when an error, a stock answer or an unanswered question came after it.
   */
  askable: boolean;
  /** Brought back from the kept conversation, or no longer the latest: it says when its numbers were counted. */
  older: boolean;
  /**
   * Asks a follow-up as an ordinary question (the same as typing it). Left out while a question is on its way or the
   * conversation is being read: the screen would not send it then, so nothing offers to.
   */
  onAsk?: ((question: string) => void) | undefined;
}

/** A part is read once per answer object, however often the conversation is drawn again (every keystroke). */
const parts = new WeakMap<SommelierAnswer, InteractiveAnswer | null>();

/**
 * The answer's part when it can be drawn: its sound wines (`readInteractive` checks the envelope whole and each wine
 * on its own, dropping the unsound ones), on an answer that is not a plan, and about at least one of the answer's
 * cards. Null otherwise: the answer is drawn as before.
 */
export function interactivePart(answer: SommelierAnswer): InteractiveAnswer | null {
  if (parts.has(answer)) return parts.get(answer)!;
  const read =
    answer.plan || answer.interactive === undefined ? null : readInteractive(answer.interactive);
  const part =
    read && answer.bottles.some((b) => read.wines.some((w) => w.vintageId === b.vintageId))
      ? read
      : null;
  parts.set(answer, part);
  return part;
}

/** One sentence for assistive technology, said once after the changes have stopped coming. */
function useAnnouncer(delayMs = 600): [string, (sentence: string) => void] {
  const [said, setSaid] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return [
    said,
    (sentence) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setSaid(sentence), delayMs);
    },
  ];
}

/**
 * One wine of an interactive answer: the mini card with, laid out inside it, the drinking window, how to serve it
 * (only when the answer's own annotations say so), the quantity planner and the actions. A card the part does not
 * cover is drawn as before (`legacy`).
 */
export function InteractiveCard({
  part,
  answer,
  bottle,
  first,
  emphasis = null,
  turn,
  legacy,
}: {
  part: InteractiveAnswer;
  answer: SommelierAnswer;
  bottle: SommelierBottle;
  first: boolean;
  /** What the question asked about the wines: that part comes first. */
  emphasis?: "serving" | "keeping" | null;
  turn: InteractiveTurn;
  /** Today's drawing of this card, for a wine the part does not cover. */
  legacy: ReactNode;
}) {
  const plannerId = `${useId()}-planner`;
  const wine = part.wines.find((w) => w.vintageId === bottle.vintageId) ?? null;
  // A stock answer is about this wine: its planner is part of the answer, with the need the question stated.
  const stock = answer.stock?.wine?.vintageId === bottle.vintageId ? answer.stock : null;
  // Open at first only on the newest turn whose question stated a number of people.
  const [startedOpen] = useState(stock !== null && stock.need !== null && turn.newest);
  const [plannerOpen, setPlannerOpen] = useState(startedOpen);
  const [said, announce] = useAnnouncer();
  const t = useTranslations("sommelier");
  if (!wine) return legacy;
  const name = stockWineName(bottle);
  // Nothing today's card says is lost: the phase's advice sentence ("Kan nu open, wordt nog beter") stays, in the
  // same words. A wine with a phase but no years gets that sentence alone: never "no window known" beside a pill
  // that states its phase.
  const advice = drinkAdvice(wine.drink, t);
  const adviceLine = advice ? (
    <p key="advice" className="text-ink" data-testid="interactive-advice">
      {advice}
    </p>
  ) : null;
  const window =
    advice !== null && wine.drink.from === null && wine.drink.until === null ? null : (
      <DrinkTimeline
        key="window"
        drink={wine.drink}
        // The same year on the server and in the browser (but for the first seconds of a new year).
        thisYear={new Date().getUTCFullYear()}
        wineName={name}
        emphasis={emphasis === "keeping"}
      />
    );
  const serving = wine.serving ? (
    <ServingCard key="serving" serving={wine.serving} emphasis={emphasis === "serving"} />
  ) : // Asked how to serve a wine the app's facts say too little about: said, as the card always said it (only when
  // the answer carries the app's facts for this wine: part `annotate`).
  emphasis === "serving" && answer.annotations?.some((a) => a.vintageId === wine.vintageId) ? (
    <p key="serving" className="text-ink-2" data-testid="interactive-serving-unknown">
      {t("annotate.serve.unknown")}
    </p>
  ) : null;
  return (
    <MiniWineCard
      bottle={bottle}
      wine={wine}
      first={first}
      defaultOpen={stock !== null && turn.newest}
    >
      {emphasis === "serving" ? [serving, adviceLine, window] : [adviceLine, window, serving]}
      {/* The actions come before the planner they open: what opens follows its button. */}
      <AnswerActions
        bottle={bottle}
        // Open already as the stock answer itself: nothing to open. Any other card (an older or a bare stock answer
        // too) opens and closes its planner here.
        onEnough={startedOpen ? undefined : () => setPlannerOpen((open) => !open)}
        enoughControls={plannerId}
        enoughOpen={plannerOpen}
        // "Why this wine?" is a question about the model's own choice, asked from the askable answer only.
        onAsk={answer.source === "ai" && !stock && turn.askable ? turn.onAsk : undefined}
      />
      <QuantityPlanner
        id={plannerId}
        stock={wine.stock}
        {...plannerAskedFor(answer, bottle.vintageId)}
        wineName={name}
        open={plannerOpen}
        announce={announce}
      />
      <p role="status" className="sr-only" data-testid="interactive-status">
        {said}
      </p>
    </MiniWineCard>
  );
}

/**
 * Where a card's planner starts, from what the question said about people:
 *  - a stock answer about this wine: the need it counted with;
 *  - a bottles count for the people named (part `quantities`, the cards as alternatives): the same people and
 *    gathering by the rule of thumb, but only when that comes to the very bottles the count shows for this wine (the
 *    planner never contradicts a number on the same screen);
 *  - otherwise no start. `named` says whether the question did name people (a number out of range, a menu's count,
 *    a count the planner would differ from), so the planner never claims that no number was named.
 */
export function plannerAskedFor(
  answer: SommelierAnswer,
  vintageId: string,
): { asked: PourNeed | null; named: boolean } {
  const stock = answer.stock?.wine?.vintageId === vintageId ? answer.stock : null;
  if (stock?.need) return { asked: stock.need, named: true };
  if (stock && stock.peopleOutOfRange !== undefined) return { asked: null, named: true };
  const quantity = answer.quantity;
  if (!quantity) return { asked: null, named: false };
  const line = quantity.wines.find((w) => w.vintageId === vintageId);
  if (quantity.mode === "alternatives" && line) {
    const need = pourNeedFor({
      guests: quantity.guests,
      glassesEach: null,
      gathering: quantity.gathering,
    });
    if (need.bottles === line.needed) return { asked: need, named: true };
  }
  return { asked: null, named: true };
}

/** "3 dec, 13:15" in the reader's own time; null for a time that is not one. */
export function countedWhen(iso: string, locale: string, timeZone?: string): string | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(at);
}

const never = () => () => {};

/**
 * "Geteld 3 dec, 13:15": once under a kept or older answer, so its numbers are read as of that moment (the wine's
 * page always shows the cellar as it is now). In the reader's own time zone, which only the browser knows: drawn
 * after the page has come to life, never by the server (whose clock is elsewhere).
 */
export function InteractiveCounted({ part }: { part: InteractiveAnswer }) {
  const t = useTranslations("sommelier");
  const locale = useLocale();
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const when = inBrowser ? countedWhen(part.countedAt, locale) : null;
  // The server keeps the line's place (it cannot know the reader's time zone, but it knows there will be a line):
  // the answers below it do not move when the page comes to life.
  if (!inBrowser && !Number.isNaN(Date.parse(part.countedAt)))
    return (
      <p aria-hidden="true" className="px-1 text-caption text-ink-2">
        {"\u00a0"}
      </p>
    );
  if (!when) return null;
  return (
    <p className="px-1 text-caption text-ink-2" data-testid="interactive-counted">
      <time dateTime={part.countedAt}>{t("interactive.card.counted", { when })}</time>
    </p>
  );
}

/**
 * A stock answer's counted lines beside its planner (Sommelier Polish item 2): the first line, what the cellar holds,
 * as the lead (16/24 semibold); the facts after it small (14/20, secondary ink); and the conclusion again in the lead's
 * size and ink, so a shortage never reads as a footnote. A shortage (short, or possibly short) is also marked by a rule
 * in the danger colour beside it; its words say it as well. A reservation of unknown size limits what is free, so it
 * stays in full ink among the facts. With the switch off this is not drawn: the answer keeps the display face.
 */
export function StockWords({
  text,
  conclusion,
}: {
  text: string;
  conclusion: { lines: number; short: boolean; reservedUnknown: boolean };
}) {
  const [lead, ...after] = text.split("\n");
  const ending = Math.min(conclusion.lines, after.length);
  const facts = after.slice(0, after.length - ending);
  const end = after.slice(after.length - ending);
  const reserve = conclusion.reservedUnknown && facts.length > 0 ? facts[0] : null;
  const rest = reserve === null ? facts : facts.slice(1);
  return (
    <>
      <span className="block text-body font-semibold text-ink" data-testid="stock-lead">
        {lead}
      </span>
      {reserve !== null && (
        <span className="mt-1 block text-small font-semibold text-ink" data-testid="stock-reserve">
          {reserve}
        </span>
      )}
      {rest.length > 0 && (
        <span className="mt-1 block text-small text-ink-2" data-testid="stock-lines">
          {rest.join("\n")}
        </span>
      )}
      {end.length > 0 && (
        <span
          className={cn(
            "mt-2 block text-body font-semibold text-ink",
            conclusion.short && "border-l-4 border-danger pl-3",
          )}
          data-testid="stock-conclusion"
          data-short={conclusion.short ? "" : undefined}
        >
          {end.join("\n")}
        </span>
      )}
    </>
  );
}
