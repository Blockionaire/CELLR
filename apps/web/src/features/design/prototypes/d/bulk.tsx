"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { Field } from "@/ui/field";
import { AlertIcon, CheckIcon, ChevronLeftIcon, CloseIcon } from "@/ui/icons";
import { Stepper } from "@/ui/stepper";
import { ProtoPicture } from "../parts";
import { PrototypeControl, PrototypeStateButton } from "../shell";
import { useProtoStore } from "../store";
import { ProtoPortrait } from "./bits";
import { GalleryIcon, GlassButton, PRIVACY, SHOTS, Shutter, Viewfinder, type Shot } from "./camera";

/**
 * Scanning several bottles, as its own flow (Phase 1d). It follows what the app's Bulk Scan does today and changes
 * none of it: one photo per wine, up to 20 in a batch, each read while you go on; then one overview to check,
 * correct, count together and add. What is new is the picture: the camera fills the phone, the batch is a tray of
 * the bottles themselves under your thumb, and the overview shows each result as the wine it will be.
 *
 * THE CAMERA IS SIMULATED and all four wines are made up. The prototype holds four photos; the app holds 20.
 * Bulk Scan belongs to Premium in the app: that gate is not part of this prototype and is not changed by it.
 */
const LIMIT = 20;
const READ_MS = 1400;

type ItemState = "reading" | "ready" | "attention" | "owned";
interface Item {
  shot: Shot;
  state: ItemState;
  count: number;
  approved: boolean;
  year: string;
}
const settled = (shot: Shot): ItemState =>
  shot.outcome === "check" ? "attention" : shot.outcome === "owned" ? "owned" : "ready";

const STATE_WORDS: Record<ItemState, string> = {
  reading: "wordt gelezen",
  ready: "klaar",
  attention: "even controleren",
  owned: "staat al in je kelder",
};

export function BulkPrototype() {
  const { add } = useProtoStore();
  const [items, setItems] = useState<Item[]>([]);
  const [step, setStep] = useState<"capture" | "review" | "done">("capture");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const next = SHOTS[items.length];
  const read = items.filter((i) => i.state !== "reading").length;
  const approved = items.filter((i) => i.approved);
  const approvedBottles = approved.reduce((n, i) => n + i.count, 0);

  const shoot = () => {
    if (!next) return;
    const index = items.length;
    setItems((all) => [
      ...all,
      {
        shot: next,
        state: "reading",
        count: 1,
        approved: false,
        year: next.outcome === "check" ? "" : String(next.wine.year),
      },
    ]);
    timers.current.push(
      setTimeout(
        () =>
          setItems((all) =>
            all.map((it, i) => (i === index ? { ...it, state: settled(it.shot) } : it)),
          ),
        READ_MS,
      ),
    );
  };
  const fill = (to: "review" | "done") => {
    timers.current.forEach(clearTimeout);
    const all = SHOTS.map((shot, i) => ({
      shot,
      state: settled(shot),
      count: i === 0 ? 2 : 1,
      approved: to === "done" ? shot.outcome !== "check" : i === 0,
      year: shot.outcome === "check" ? "" : String(shot.wine.year),
    }));
    setItems(all);
    if (to === "done")
      all.filter((i) => i.approved).forEach((i) => add({ ...i.shot.wine, bottles: i.count }));
    setStep(to);
  };
  const change = (index: number, patch: Partial<Item>) =>
    setItems((all) => all.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  const finish = () => {
    approved.forEach((i) =>
      add({ ...i.shot.wine, year: Number(i.year) || i.shot.wine.year, bottles: i.count }),
    );
    setStep("done");
  };

  const controls = (
    <div data-prototype-chrome className="pb-3">
      <PrototypeControl label="Toestand">
        <PrototypeStateButton
          active={step === "capture"}
          onClick={() => {
            timers.current.forEach(clearTimeout);
            setItems([]);
            setStep("capture");
          }}
        >
          Fotograferen
        </PrototypeStateButton>
        <PrototypeStateButton active={step === "review"} onClick={() => fill("review")}>
          Controleren
        </PrototypeStateButton>
        <PrototypeStateButton active={step === "done"} onClick={() => fill("done")}>
          Toegevoegd
        </PrototypeStateButton>
      </PrototypeControl>
    </div>
  );

  if (step === "capture") {
    return (
      <>
        {controls}
        <div className="relative min-h-[36rem] flex-1">
          <Viewfinder
            shot={next ?? SHOTS[SHOTS.length - 1]!}
            state={next ? "live" : "frozen"}
            className="absolute inset-0"
          >
            <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/55 to-transparent px-4 pb-8 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
              <Link
                href="/design/prototypes/scan"
                aria-label="Terug naar één fles scannen"
                className="grid size-11 place-items-center rounded-full bg-black/45 text-white backdrop-blur-md"
              >
                <CloseIcon size={20} />
              </Link>
              <p className="rounded-full bg-black/45 px-4 py-2 text-small text-white backdrop-blur-md">
                <span className="font-medium tnum">{items.length}</span> van{" "}
                <span className="tnum">{LIMIT}</span> foto’s
              </p>
              <span className="size-11" />
            </div>

            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-16">
              {items.length === 0 ? (
                <>
                  <p className="text-center text-small font-medium text-white">
                    Eén foto per wijn. Ga gerust door: we lezen ze ondertussen.
                  </p>
                  <p className="mx-auto mt-1 max-w-[19rem] text-center text-micro leading-snug text-white/70">
                    {PRIVACY}
                  </p>
                </>
              ) : (
                <>
                  <p aria-live="polite" className="text-center text-caption text-white/80">
                    <span className="tnum">{read}</span> van{" "}
                    <span className="tnum">{items.length}</span> gelezen
                    {!next && " · dit prototype houdt vier foto’s"}
                  </p>
                  {/* the batch: the bottles themselves, the newest on the right */}
                  <ul
                    aria-label="Foto’s in deze batch"
                    className="scrollbar-none relative mt-2 flex justify-center gap-2 overflow-x-auto py-1"
                  >
                    {items.map((item, i) => (
                      <li
                        key={item.shot.wine.id}
                        aria-label={`Foto ${i + 1}: ${STATE_WORDS[item.state]}`}
                        className="ds-panel-in relative h-[4.5rem] w-[3.25rem] shrink-0 overflow-hidden rounded-[12px] ring-1 ring-white/25"
                      >
                        <ProtoPicture
                          wine={item.shot.wine}
                          className="h-full w-full"
                          bottleClassName="h-[86%]"
                        />
                        <TrayMark state={item.state} />
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div className="mt-4 flex items-center justify-between">
                <GlassButton
                  label="Kies foto’s uit je bibliotheek"
                  onClick={shoot}
                  className="size-12"
                >
                  <GalleryIcon />
                </GlassButton>
                <Shutter
                  label="Maak een foto van het volgende etiket"
                  onClick={shoot}
                  disabled={!next}
                />
                {items.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setStep("review")}
                    className="h-12 rounded-full bg-[#e3c285] px-4 text-small font-semibold text-[#2b0b14] transition-transform duration-quick active:scale-[0.97]"
                  >
                    Controleren
                  </button>
                ) : (
                  <span className="w-[6.5rem]" />
                )}
              </div>
            </div>
          </Viewfinder>
        </div>
      </>
    );
  }

  if (step === "done") {
    const wines = approved.length;
    return (
      <>
        {controls}
        <div className="flex flex-1 flex-col px-gutter pb-8 pt-8 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-ok text-canvas">
            <CheckIcon size={28} className="ds-draw" />
          </span>
          <div role="status">
            <h1 className="mt-4 font-display text-display leading-none">In je kelder</h1>
          </div>
          <p className="mt-2 text-body text-ink-2">
            {wines === 1 ? "1 wijn" : `${wines} wijnen`},{" "}
            {approvedBottles === 1 ? "1 fles" : `${approvedBottles} flessen`}, uit één batch.
          </p>
          <ul aria-label="Toegevoegde wijnen" className="mt-4 flex justify-center">
            {approved.map((i) => (
              <li key={i.shot.wine.id} className="-mx-1.5">
                <ProtoPortrait wine={i.shot.wine} className="h-40 w-20" />
              </li>
            ))}
          </ul>
          <ul className="mt-5 divide-y divide-hairline border-y border-hairline text-left">
            {approved.map((i) => (
              <li key={i.shot.wine.id} className="flex items-baseline justify-between gap-3 py-2.5">
                <span className="min-w-0 truncate font-display text-title leading-tight">
                  {i.shot.wine.name}
                </span>
                <span className="shrink-0 text-small text-ink-2 tnum">×{i.count}</span>
              </li>
            ))}
          </ul>
          {items.length > approved.length && (
            <p className="mt-3 text-caption text-ink-2">
              {items.length - approved.length === 1
                ? "1 foto is"
                : `${items.length - approved.length} foto’s zijn`}{" "}
              weggelaten.
            </p>
          )}
          <div className="mt-6 flex gap-2">
            <Link href="/design/prototypes/cellar" className={buttonStyles({ block: true })}>
              Naar je kelder
            </Link>
            <Button
              variant="secondary"
              className="shrink-0"
              onClick={() => {
                setItems([]);
                setStep("capture");
              }}
            >
              Nieuwe batch
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {controls}
      <div className="flex flex-1 flex-col px-gutter pb-28">
        <header className="flex items-center gap-2 pt-2">
          <button
            type="button"
            onClick={() => setStep("capture")}
            aria-label="Terug naar de camera"
            className={buttonStyles({
              variant: "secondary",
              size: "icon",
              className: "-ml-1 shrink-0",
            })}
          >
            <ChevronLeftIcon size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-headline leading-none">Controleren</h1>
            <p aria-live="polite" className="mt-1 text-small text-ink-2">
              <span className="tnum">{read}</span> van <span className="tnum">{items.length}</span>{" "}
              gelezen · <span className="tnum">{approved.length}</span> gecontroleerd
            </p>
          </div>
        </header>

        <ul className="mt-4 flex flex-col gap-3">
          {items.map((item, i) => (
            <li
              key={item.shot.wine.id}
              className={cn(
                "rounded-card bg-surface p-3 shadow-raised ring-1 transition-colors duration-base",
                item.approved ? "ring-ok/50" : "ring-hairline",
              )}
            >
              <div className="flex gap-3">
                <ProtoPicture
                  wine={item.shot.wine}
                  className="h-24 w-[4.25rem] shrink-0 rounded-[12px]"
                  bottleClassName="h-[86%]"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-micro font-medium uppercase tracking-[0.14em] text-bronze">
                    {item.shot.wine.producer}
                  </p>
                  <h2 className="line-clamp-2 font-display text-title leading-[1.12]">
                    {item.shot.wine.name}
                  </h2>
                  <p className="mt-0.5 text-caption text-ink-2">
                    Foto {i + 1}
                    {item.year && (
                      <>
                        {" · "}
                        <span className="tnum">{item.year}</span>
                      </>
                    )}{" "}
                    · {item.shot.wine.region}
                  </p>
                  {item.state === "reading" && (
                    <p className="mt-1.5 inline-flex items-center gap-2 text-caption text-ink-2">
                      <span
                        aria-hidden="true"
                        className="size-3.5 animate-spin rounded-full border-2 border-ink/15 border-t-accent-fg motion-reduce:animate-none"
                      />
                      Wordt gelezen
                    </p>
                  )}
                  {item.state === "owned" && (
                    <p className="mt-1.5 text-caption font-medium text-young-ink">
                      Staat al in je kelder: deze tellen erbij.
                    </p>
                  )}
                  {item.state === "attention" && (
                    <p className="mt-1.5 inline-flex items-center gap-1.5 text-caption font-medium text-fading-ink">
                      <AlertIcon size={14} />
                      Geen jaargang gelezen
                    </p>
                  )}
                </div>
              </div>
              {item.state !== "reading" && (
                <div className="mt-3 flex items-end justify-between gap-3 border-t border-hairline pt-3">
                  {item.state === "attention" ? (
                    <Field
                      label="Jaargang"
                      inputMode="numeric"
                      placeholder="bijv. 2022"
                      value={item.year}
                      onChange={(e) => change(i, { year: e.target.value, approved: false })}
                      className="w-28"
                    />
                  ) : (
                    <Stepper
                      label={`Flessen voor foto ${i + 1}`}
                      value={item.count}
                      onChange={(count) => change(i, { count })}
                      min={1}
                      max={24}
                    />
                  )}
                  <Button
                    variant={item.approved ? "tonal" : "secondary"}
                    size="sm"
                    aria-pressed={item.approved}
                    disabled={item.state === "attention" && !/^\d{4}$/.test(item.year)}
                    onClick={() => change(i, { approved: !item.approved })}
                    className="h-11 shrink-0 px-4"
                  >
                    {item.approved && <CheckIcon size={16} />}
                    {item.approved ? "Klopt" : `Foto ${i + 1} klopt`}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {items.length === 0 && (
          <p className="mt-8 text-center text-body text-ink-2">Geen foto’s in deze batch.</p>
        )}
      </div>

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-20 -mt-24 px-gutter">
        <div className="rounded-full bg-surface/90 p-1.5 shadow-floating ring-1 ring-hairline backdrop-blur-xl">
          <Button block disabled={approved.length === 0} onClick={finish}>
            {approved.length === 0
              ? "Controleer een foto om toe te voegen"
              : approvedBottles === 1
                ? "1 gecontroleerde fles toevoegen"
                : `${approvedBottles} gecontroleerde flessen toevoegen`}
          </Button>
        </div>
      </div>
    </>
  );
}

function TrayMark({ state }: { state: ItemState }) {
  if (state === "reading")
    return (
      <span className="absolute inset-0 grid place-items-center bg-black/45">
        <span
          aria-hidden="true"
          className="size-5 animate-spin rounded-full border-2 border-white/30 border-t-white motion-reduce:animate-none"
        />
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute bottom-1 right-1 grid size-5 place-items-center rounded-full text-white ring-2 ring-black/30",
        state === "attention"
          ? "bg-[#b4552f]"
          : state === "owned"
            ? "bg-[#3d7a8a]"
            : "bg-[#2f6b3c]",
      )}
    >
      {state === "attention" ? (
        <span className="text-[0.6875rem] font-bold leading-none">!</span>
      ) : (
        <CheckIcon size={12} />
      )}
    </span>
  );
}
