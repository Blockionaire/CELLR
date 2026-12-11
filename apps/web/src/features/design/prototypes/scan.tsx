"use client";

import Link from "next/link";
import { useState } from "react";
import { BottleGlyph } from "@/ui/bottle-glyph";
import { Button, buttonStyles } from "@/ui/button";
import { Card } from "@/ui/card";
import { cn } from "@/ui/cn";
import { Field } from "@/ui/field";
import { CheckIcon } from "@/ui/icons";
import { PageHeader } from "@/ui/page-header";
import { ProgressBar, ProgressSteps } from "@/ui/progress";
import { RollingNumber } from "@/ui/rolling-number";
import { StatusPill } from "@/ui/status-pill";
import { Stepper } from "@/ui/stepper";
import { NOW, RACKS, slotsOf, totalBottles, type ProtoWine } from "./data";
import { ProtoPicture, wineHref } from "./parts";
import { PrototypeControl, PrototypeStateButton } from "./shell";
import { useProtoStore } from "./store";

/**
 * Prototype of the scanner and its review (Redesign 2.0, phase 1c; fictional data). One flow with three named steps:
 * Photo, Check, Place. THE CAMERA IS OFF and nothing is read: pressing the shutter shows a result that was written in
 * advance. The reading state has no percentage, because the app does not know how far reading is.
 */
type Step = "camera" | "reading" | "review" | "done";
const STEP_INDEX: Record<Step, number> = { camera: 0, reading: 0, review: 1, done: 2 };

/** What the made-up label "says": the wine the prepared result adds. */
const SCANNED: ProtoWine = {
  id: "clos-du-moulin-2020",
  producer: "Domaine du Clos du Moulin",
  name: "Saint-Joseph Les Granits",
  year: 2020,
  type: "red",
  region: "Rhône",
  country: "Frankrijk",
  grapes: "Syrah",
  bottles: 1,
  price: 28,
  phase: "ready",
  window: { start: 2022, ready: 2024, peak: 2027, fade: 2032, end: 2036 },
  place: null,
  rating: null,
  favourite: false,
  pairs: ["Lamsvlees", "Gegrilde groenten", "Harde kaas"],
  taste: { body: 4, tannin: 3, acidity: 3, fruit: 4, oak: 2, sweetness: 1 },
  note: null,
  added: `december ${NOW}`,
};

export function ScanPrototype() {
  const { wines, add, place } = useProtoStore();
  const [step, setStep] = useState<Step>("camera");
  const [name, setName] = useState(SCANNED.name);
  const [year, setYear] = useState(String(SCANNED.year));
  const [count, setCount] = useState(2);
  const [spot, setSpot] = useState<{ rack: string; row: number; col: number } | null>(null);

  const added = wines.find((w) => w.id === SCANNED.id);
  const draft: ProtoWine = {
    ...SCANNED,
    name: name.trim() || SCANNED.name,
    year: Number(year) || SCANNED.year,
    bottles: count,
  };
  const restart = () => {
    setStep("camera");
    setSpot(null);
  };

  return (
    <div>
      <PrototypeControl label="Prototype · staat">
        {(
          [
            ["camera", "Camera"],
            ["reading", "Lezen"],
            ["review", "Controle"],
            ["done", "Gelukt"],
          ] as const
        ).map(([key, label]) => (
          <PrototypeStateButton
            key={key}
            active={step === key}
            onClick={() => {
              // "Done" without the steps before it still needs the bottle to exist
              if (key === "done" && !added) add(draft);
              setStep(key);
            }}
          >
            {label}
          </PrototypeStateButton>
        ))}
      </PrototypeControl>

      <div className="px-gutter">
        <PageHeader compact title="Fles scannen" />
        <ProgressSteps
          label="Stappen van het scannen"
          steps={["Foto", "Controle", "Plek"]}
          current={STEP_INDEX[step]}
        />
      </div>

      {(step === "camera" || step === "reading") && (
        <div className="px-gutter pt-4">
          <div className="relative flex h-[26rem] flex-col items-center justify-between overflow-hidden rounded-sheet bg-hero p-5 text-hero-ink">
            <p className="text-center text-small opacity-90">
              {step === "camera"
                ? "Goed licht, geen weerspiegeling en het etiket beeldvullend."
                : "Etiket wordt gelezen…"}
            </p>
            {/* the frame the label goes in */}
            <div className="relative grid h-56 w-44 place-items-center">
              {[
                "left-0 top-0 border-l-2 border-t-2 rounded-tl-[18px]",
                "right-0 top-0 border-r-2 border-t-2 rounded-tr-[18px]",
                "left-0 bottom-0 border-l-2 border-b-2 rounded-bl-[18px]",
                "right-0 bottom-0 border-r-2 border-b-2 rounded-br-[18px]",
              ].map((corner) => (
                <span
                  key={corner}
                  aria-hidden="true"
                  className={cn("absolute size-7 border-hero-gold/80", corner)}
                />
              ))}
              <BottleGlyph
                shape="bordeaux"
                tint="red"
                mark="CLOS"
                year="2020"
                className={cn(
                  "h-[88%] w-auto transition-opacity duration-base",
                  step === "camera" ? "opacity-35" : "opacity-90",
                )}
              />
              {step === "reading" && (
                // a line of light that passes over the label: movement that says "busy", never how far
                <span
                  aria-hidden="true"
                  className="ds-sweep absolute inset-x-2 top-0 h-0.5 rounded-full bg-hero-gold shadow-[0_0_14px_2px_var(--hero-gold)] [--ds-sweep:14rem] motion-reduce:top-1/2"
                />
              )}
            </div>
            {step === "camera" ? (
              <div className="flex w-full items-center justify-center">
                <button
                  type="button"
                  aria-label="Maak een foto van het etiket"
                  onClick={() => setStep("review")}
                  className="grid size-[4.5rem] place-items-center rounded-full border-[3px] border-hero-ink/90 transition-transform duration-quick ease-cellr active:scale-90"
                >
                  <span className="block size-14 rounded-full bg-hero-ink" />
                </button>
              </div>
            ) : (
              <div role="status" className="w-full text-center">
                <p className="text-small opacity-90">Dit duurt meestal een paar seconden.</p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1 text-hero-ink hover:bg-white/10"
                  onClick={() => setStep("camera")}
                >
                  Annuleren
                </Button>
              </div>
            )}
          </div>
          <p className="mt-3 text-center text-caption text-ink-3">
            {step === "camera"
              ? "In dit prototype staat de camera uit: de sluiterknop toont een voorbereid resultaat."
              : "Zo ziet lezen eruit. Geen percentage: de app weet niet hoe ver het is."}
          </p>
          <p className="mt-2 text-center text-caption text-ink-3">
            Om het etiket te lezen sturen we je foto naar onze AI-partner. Er wordt niets anders
            gedeeld en de foto blijft bewaard in je eigen kelder.
          </p>
        </div>
      )}

      {step === "review" && (
        <div key="review" className="ds-panel-in px-gutter pt-4">
          <Card padding="none" className="overflow-hidden">
            <div className="flex gap-4 p-card-sm">
              <ProtoPicture
                wine={draft}
                className="h-36 w-24 shrink-0 rounded-tile"
                bottleClassName="h-[82%]"
              />
              <div className="min-w-0 flex-1">
                <p className="eyebrow truncate">{draft.producer}</p>
                <p className="mt-0.5 font-display text-title leading-tight text-balance">
                  {draft.name}
                </p>
                <p className="mt-1 text-small text-ink-2">
                  {draft.year} · {draft.region}, {draft.country}
                </p>
                <p className="mt-2 text-caption text-ink-3">Voorbereid resultaat · niets gelezen</p>
              </div>
            </div>
          </Card>

          <h2 className="mt-5 font-display text-title">Klopt dit?</h2>
          <p className="text-small text-ink-2">
            Bij elk veld staat waar het vandaan komt. Wat is aangevuld, kijk je even na.
          </p>
          <div className="mt-4 flex flex-col gap-4">
            <Sourced source="label">
              <Field
                label="Naam van de wijn"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Sourced>
            <Sourced source="label">
              <Field
                label="Jaargang"
                inputMode="numeric"
                value={year}
                onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
            </Sourced>
            <Sourced source="filled">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-control border border-hairline px-4 py-3 text-small">
                <dt className="text-ink-3">Streek</dt>
                <dd>
                  {draft.region}, {draft.country}
                </dd>
                <dt className="text-ink-3">Druif</dt>
                <dd>{draft.grapes}</dd>
                <dt className="text-ink-3">Type</dt>
                <dd>Rood</dd>
              </dl>
            </Sourced>
            <div className="flex items-center justify-between gap-4">
              <span className="text-body">Hoeveel flessen?</span>
              <Stepper label="Aantal flessen" value={count} onChange={setCount} min={1} max={24} />
            </div>
          </div>

          <div className="sticky bottom-[calc(var(--nav-height)+0.5rem)] z-20 mt-6">
            <div className="flex items-center gap-2 rounded-full bg-surface/90 p-1.5 shadow-floating backdrop-blur-xl">
              <Button variant="ghost" onClick={restart}>
                Opnieuw
              </Button>
              <Button
                block
                onClick={() => {
                  add(draft);
                  setStep("done");
                }}
              >
                Toevoegen aan kelder
              </Button>
            </div>
          </div>
        </div>
      )}

      {step === "done" && (
        <div key="done" className="ds-panel-in px-gutter pt-6">
          <div role="status" className="flex flex-col items-center text-center">
            <span className="relative grid size-16 place-items-center">
              <span
                aria-hidden="true"
                className="ds-ring-out absolute inset-0 rounded-full border-2 border-ready"
              />
              <span className="grid size-12 place-items-center rounded-full bg-ready text-canvas">
                <CheckIcon size={24} strokeWidth={2.25} className="ds-draw" />
              </span>
            </span>
            <h2 className="mt-3 font-display text-headline">Toegevoegd</h2>
            <p className="mt-1 text-body text-ink-2 text-balance">
              {draft.bottles === 1 ? "Eén fles" : `${draft.bottles} flessen`}{" "}
              {(added ?? draft).name}. Je kelder telt nu{" "}
              <span className="font-medium text-ink">
                <RollingNumber value={totalBottles(wines)} locale="nl" />
              </span>{" "}
              flessen.
            </p>
          </div>

          <h3 className="mt-6 font-display text-title">Waar komt hij te liggen?</h3>
          <p className="text-small text-ink-2">Tik op een vrije plek. Overslaan kan ook.</p>
          <div className="mt-3 flex flex-col gap-3">
            {RACKS.slice(0, 2).map((rack) => {
              const slots = slotsOf(
                rack,
                wines.filter((w) => w.id !== SCANNED.id),
              );
              const filled = slots.filter((s) => s.wine).length;
              return (
                <Card key={rack.name} padding="sm">
                  <ProgressBar
                    caption
                    size="sm"
                    label={rack.name}
                    value={filled}
                    max={slots.length}
                    valueText={`${slots.length - filled} plekken vrij`}
                  />
                  <div
                    role="group"
                    aria-label={`Vrije plekken in ${rack.name}`}
                    className="mt-3 grid gap-1.5"
                    style={{ gridTemplateColumns: `repeat(${rack.cols}, minmax(0, 1fr))` }}
                  >
                    {slots.map((slot) => {
                      const here =
                        spot?.rack === rack.name && spot.row === slot.row && spot.col === slot.col;
                      return slot.wine ? (
                        <span
                          key={`${slot.row}-${slot.col}`}
                          aria-hidden="true"
                          className="grid aspect-square place-items-center"
                        >
                          <span className="block size-[72%] rounded-full bg-chart-muted" />
                        </span>
                      ) : (
                        <button
                          key={`${slot.row}-${slot.col}`}
                          type="button"
                          aria-pressed={here}
                          aria-label={`${rack.name}, rij ${slot.row}, plek ${slot.col}, vrij`}
                          onClick={() =>
                            setSpot(here ? null : { rack: rack.name, row: slot.row, col: slot.col })
                          }
                          className="grid aspect-square place-items-center rounded-full transition-transform duration-quick ease-cellr active:scale-90"
                        >
                          <span
                            className={cn(
                              "grid size-[72%] place-items-center rounded-full border transition-colors duration-quick",
                              here
                                ? "border-accent bg-accent text-accent-ink"
                                : "border-dashed border-ink-3",
                            )}
                          >
                            {here && <CheckIcon size={14} strokeWidth={2.5} />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Card>
              );
            })}
          </div>

          <div className="sticky bottom-[calc(var(--nav-height)+0.5rem)] z-20 mt-6">
            <div className="flex items-center gap-2 rounded-full bg-surface/90 p-1.5 shadow-floating backdrop-blur-xl">
              <Button variant="ghost" onClick={restart}>
                Nog een fles
              </Button>
              <Link
                href={wineHref(SCANNED.id)}
                onClick={() => {
                  if (spot) place(SCANNED.id, spot);
                }}
                className={buttonStyles({ block: true })}
              >
                {spot ? `Leg in ${spot.rack}, rij ${spot.row}` : "Klaar, zonder plek"}
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** A field of the review with where its value came from, in words: no confidence percentage is shown or implied. */
function Sourced({ source, children }: { source: "label" | "filled"; children: React.ReactNode }) {
  return (
    <div>
      {children}
      <div className="mt-1.5">
        {source === "label" ? (
          <StatusPill tone="success">Gelezen van het etiket</StatusPill>
        ) : (
          <StatusPill tone="warning">Aangevuld uit de catalogus · kijk na</StatusPill>
        )}
      </div>
    </div>
  );
}
