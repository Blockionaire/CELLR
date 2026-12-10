"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { Field } from "@/ui/field";
import { CheckIcon, CloseIcon, PinIcon } from "@/ui/icons";
import { RollingNumber } from "@/ui/rolling-number";
import { Stepper } from "@/ui/stepper";
import { slotsOf, totalBottles, type ProtoWine } from "../data";
import { wineHref } from "../parts";
import { PrototypeControl, PrototypeStateButton } from "../shell";
import { useProtoStore } from "../store";
import { ProtoPortrait } from "./bits";
import {
  CameraNotice,
  FlashIcon,
  GalleryIcon,
  GlassButton,
  KeyboardIcon,
  PRIVACY,
  SHOTS,
  Shutter,
  StackIcon,
  Snapshot,
  Viewfinder,
  type CameraState,
} from "./camera";
import { PROTO_RACKS } from "./rack-data";

/**
 * The scanner for one bottle, two concepts (Phase 1d). In both the camera is the screen, not a card on it:
 *
 *  A. full picture: the viewfinder fills the phone, the controls float on it, the result rises over the frozen
 *     photo as a sheet;
 *  B. in the app: the app's header and tab bar stay, the viewfinder takes all the room between them, the result
 *     takes the page.
 *
 * THE CAMERA IS SIMULATED (see ./camera) and the wine it "reads" is made up. The states are the app's own: the
 * camera starts off until the person turns it on, permission can be refused, reading has no percentage because
 * the app does not know how far it is, and the person checks and corrects before anything is added.
 */
type Step = "shoot" | "reading" | "review" | "done";
const SHOT = SHOTS[0]!;
const READ_MS = 1500;

function useScan() {
  const { wines, add } = useProtoStore();
  const [camera, setCamera] = useState<CameraState>("live");
  const [step, setStep] = useState<Step>("shoot");
  const [flash, setFlash] = useState(false);
  const [name, setName] = useState(SHOT.wine.name);
  const [year, setYear] = useState(String(SHOT.wine.year));
  const [count, setCount] = useState(1);
  const [rack, setRack] = useState<string | null>(null);
  // typed in by hand: then there is no picture to check the reading against
  const [taken, setTaken] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const firstFree = (rackName: string) => {
    const r = PROTO_RACKS.find((x) => x.name === rackName);
    return r ? (slotsOf(r, wines).find((s) => !s.wine) ?? null) : null;
  };
  const spot = rack ? firstFree(rack) : null;
  const scanned: ProtoWine = {
    ...SHOT.wine,
    name: name.trim() || SHOT.wine.name,
    year: Number(year) || SHOT.wine.year,
    bottles: count,
    place: rack && spot ? { rack, row: spot.row, col: spot.col } : null,
  };
  return {
    camera,
    setCamera,
    step,
    flash,
    setFlash,
    name,
    setName,
    year,
    setYear,
    count,
    setCount,
    rack,
    setRack,
    spot,
    scanned,
    total: totalBottles(wines),
    taken,
    shoot: () => {
      setTaken(true);
      setStep("reading");
      timer.current = setTimeout(() => setStep("review"), READ_MS);
    },
    manual: () => {
      setTaken(false);
      setStep("review");
    },
    again: () => {
      if (timer.current) clearTimeout(timer.current);
      setStep("shoot");
    },
    confirm: () => {
      add(scanned);
      setStep("done");
    },
    jump: (to: Step) => {
      if (timer.current) clearTimeout(timer.current);
      if (to === "done") add(scanned);
      setStep(to);
    },
  };
}
type Scan = ReturnType<typeof useScan>;

/** Lets a reviewer reach the states the real app reaches by itself. Never part of the design. */
function States({ scan }: { scan: Scan }) {
  return (
    <div data-prototype-chrome className="pb-3">
      <PrototypeControl label="Toestand">
        {(
          [
            ["live", "Camera aan"],
            ["idle", "Camera uit"],
            ["denied", "Geweigerd"],
          ] as const
        ).map(([key, label]) => (
          <PrototypeStateButton
            key={key}
            active={scan.step === "shoot" && scan.camera === key}
            onClick={() => {
              scan.jump("shoot");
              scan.setCamera(key);
            }}
          >
            {label}
          </PrototypeStateButton>
        ))}
        {(
          [
            ["reading", "Lezen"],
            ["review", "Controle"],
            ["done", "Toegevoegd"],
          ] as const
        ).map(([key, label]) => (
          <PrototypeStateButton
            key={key}
            active={scan.step === key}
            onClick={() => {
              scan.setCamera("live");
              scan.jump(key);
            }}
          >
            {label}
          </PrototypeStateButton>
        ))}
      </PrototypeControl>
    </div>
  );
}

function ReadingStatus({ className }: { className?: string }) {
  return (
    <p
      role="status"
      className={cn(
        "flex items-center gap-3 rounded-full bg-black/60 py-2.5 pl-3 pr-5 text-small text-white backdrop-blur-md",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="size-5 animate-spin rounded-full border-2 border-white/25 border-t-[#e3c285] motion-reduce:animate-none"
      />
      <span>
        <span className="block font-medium">Etiket lezen…</span>
        <span className="block text-caption text-white/75">Dit duurt een paar seconden.</span>
      </span>
    </p>
  );
}

/** What was read, to check and correct: the result as the wine it will be in the cellar, then the fields. */
function Review({ scan }: { scan: Scan }) {
  return (
    <div>
      <p className="eyebrow">{scan.taken ? "Gelezen van het etiket" : "Zelf ingevuld"}</p>
      <div className="mt-2 flex items-end gap-4">
        {/* the photo itself beside what was read from it, so "klopt het?" can be answered by looking */}
        {scan.taken ? (
          <figure className="shrink-0">
            <Snapshot
              shot={SHOT}
              label="Je foto van het etiket"
              className="h-36 w-28 rounded-[14px] ring-1 ring-hairline"
            />
            <figcaption className="mt-1 text-center text-micro text-ink-2">Je foto</figcaption>
          </figure>
        ) : (
          <ProtoPortrait wine={scan.scanned} className="h-36 w-20 shrink-0" />
        )}
        <div className={cn("min-w-0 flex-1", scan.taken ? "pb-6" : "pb-2")}>
          <p className="truncate text-micro font-medium uppercase tracking-[0.14em] text-bronze">
            {scan.scanned.producer}
          </p>
          <h2 className="mt-1 font-display text-[1.625rem] leading-[1.08] text-balance">
            {scan.scanned.name}
          </h2>
          <p className="mt-1 text-small text-ink-2">
            <span className="font-display text-title text-accent-fg tnum">{scan.scanned.year}</span>{" "}
            · {scan.scanned.region}, {scan.scanned.country}
          </p>
        </div>
      </div>

      <p className="mt-5 text-small text-ink-2">Klopt het? Verbeter wat niet goed gelezen is.</p>
      <div className="mt-3 grid grid-cols-[1fr_6rem] gap-3">
        <Field label="Naam" value={scan.name} onChange={(e) => scan.setName(e.target.value)} />
        <Field
          label="Jaargang"
          inputMode="numeric"
          value={scan.year}
          onChange={(e) => scan.setYear(e.target.value)}
        />
      </div>
      <div className="mt-4 flex items-center justify-between gap-4">
        <span className="text-body">Aantal flessen</span>
        <Stepper
          label="Aantal flessen"
          value={scan.count}
          onChange={scan.setCount}
          min={1}
          max={24}
        />
      </div>

      <fieldset className="mt-5 min-w-0">
        <legend className="text-body">
          Plek <span className="text-small text-ink-2">· optioneel</span>
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {[null, ...PROTO_RACKS.map((r) => r.name)].map((r) => (
            <button
              key={r ?? "none"}
              type="button"
              aria-pressed={scan.rack === r}
              onClick={() => scan.setRack(r)}
              className={cn(
                "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-small transition-colors duration-quick",
                scan.rack === r
                  ? "border-accent-fg bg-accent/10 font-medium text-accent-fg"
                  : "border-hairline text-ink",
              )}
            >
              {r ?? "Later kiezen"}
            </button>
          ))}
        </div>
        <p
          aria-live="polite"
          className="mt-2 flex min-h-5 items-center gap-1.5 text-caption text-ink-2"
        >
          {scan.rack &&
            (scan.spot ? (
              <>
                <PinIcon size={12} className="text-bronze" />
                De eerste fles komt op rij {scan.spot.row}, plek {scan.spot.col}; de andere op de
                volgende vrije plekken.
              </>
            ) : (
              "Dit rek is vol."
            ))}
        </p>
      </fieldset>

      <div className="mt-5 flex gap-2">
        <Button block onClick={scan.confirm}>
          {scan.count === 1 ? "1 fles toevoegen" : `${scan.count} flessen toevoegen`}
        </Button>
        <Button variant="secondary" className="shrink-0" onClick={scan.again}>
          Opnieuw
        </Button>
      </div>
    </div>
  );
}

function Done({ scan }: { scan: Scan }) {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative">
        <ProtoPortrait wine={scan.scanned} className="h-44 w-24" />
        <span className="absolute -right-3 bottom-3 grid size-10 place-items-center rounded-full bg-ok text-canvas shadow-raised ring-4 ring-canvas">
          <CheckIcon size={22} className="ds-draw" />
        </span>
      </div>
      {/* the heading stays a heading; the live region around it announces the result */}
      <div role="status">
        <h2 className="mt-4 font-display text-headline leading-tight">Toegevoegd</h2>
      </div>
      <p className="mt-1 max-w-[18rem] text-body text-ink-2 text-pretty">
        {scan.count === 1 ? "1 fles" : `${scan.count} flessen`} {scan.scanned.name}{" "}
        {scan.scanned.year}
        {scan.scanned.place ? `, in ${scan.scanned.place.rack}` : ""}.
      </p>
      <p className="mt-4 text-small text-ink-2">
        Je kelder telt nu{" "}
        <span className="text-title font-medium text-ink tnum">
          <RollingNumber value={scan.total} rollIn />
        </span>{" "}
        flessen
      </p>
      <div className="mt-5 flex w-full gap-2">
        <Button block onClick={scan.again}>
          Nog een fles scannen
        </Button>
        <Link
          href={wineHref(scan.scanned.id)}
          className={buttonStyles({ variant: "secondary", className: "shrink-0" })}
        >
          Bekijk wijn
        </Link>
      </div>
    </div>
  );
}

// ---- A: the camera fills the phone ----------------------------------------------------------------------------

export function ScanPrototypeA() {
  const scan = useScan();
  const shooting = scan.step === "shoot";
  const sheet = scan.step === "review" || scan.step === "done";
  return (
    <>
      <States scan={scan} />
      <div className="relative min-h-[36rem] flex-1">
        <Viewfinder
          shot={SHOT}
          state={shooting ? scan.camera : scan.camera === "live" ? "frozen" : scan.camera}
          reading={scan.step === "reading"}
          className="absolute inset-0"
        >
          {shooting && <CameraNotice state={scan.camera} onStart={() => scan.setCamera("live")} />}

          {/* top: leave, the two modes, the flash */}
          <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/55 to-transparent px-4 pb-8 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
            <Link
              href="/design/prototypes/cellar"
              aria-label="Scanner sluiten"
              className="grid size-11 place-items-center rounded-full bg-black/45 text-white backdrop-blur-md"
            >
              <CloseIcon size={20} />
            </Link>
            {shooting && (
              <>
                <nav
                  aria-label="Scanmodus"
                  className="flex rounded-full bg-black/45 p-1 text-small backdrop-blur-md"
                >
                  <span
                    aria-current="page"
                    className="inline-flex h-9 items-center rounded-full bg-white/90 px-4 font-medium text-[#1f1417]"
                  >
                    Eén fles
                  </span>
                  <Link
                    href="/design/prototypes/bulk"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-white"
                  >
                    <StackIcon size={16} />
                    Meerdere
                  </Link>
                </nav>
                <GlassButton
                  label="Flits (alleen waar de telefoon het toelaat)"
                  pressed={scan.flash}
                  onClick={() => scan.setFlash(!scan.flash)}
                  className={scan.camera === "live" ? "" : "invisible"}
                >
                  <FlashIcon size={20} />
                </GlassButton>
              </>
            )}
            {!shooting && <span className="size-11" />}
          </div>

          {scan.step === "reading" && (
            <ReadingStatus className="absolute bottom-[calc(env(safe-area-inset-bottom)+7rem)] left-1/2 -translate-x-1/2" />
          )}

          {/* bottom: within reach of a thumb */}
          {shooting && (
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-6 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-16">
              {scan.camera === "live" && (
                <p className="text-center text-small font-medium text-white">
                  Zet het etiket in het kader
                </p>
              )}
              <p className="mx-auto mt-1 max-w-[19rem] text-center text-micro leading-snug text-white/70">
                {PRIVACY}
              </p>
              <div className="mt-4 flex items-center justify-between">
                <GlassButton
                  label="Kies een foto uit je bibliotheek"
                  onClick={scan.shoot}
                  className="size-12"
                >
                  <GalleryIcon />
                </GlassButton>
                <Shutter label="Maak een foto van het etiket" onClick={scan.shoot} />
                <GlassButton
                  label="Zelf invullen zonder foto"
                  onClick={scan.manual}
                  className="size-12"
                >
                  <KeyboardIcon />
                </GlassButton>
              </div>
            </div>
          )}
        </Viewfinder>

        {/* the result rises over the frozen photo */}
        {sheet && (
          <div className="ds-panel-in absolute inset-x-0 bottom-0 max-h-[86%] overflow-y-auto rounded-t-sheet bg-canvas px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-3 text-ink shadow-overlay">
            <span
              aria-hidden="true"
              className="mx-auto mb-4 block h-1 w-10 rounded-full bg-ink/15"
            />
            {scan.step === "review" ? <Review scan={scan} /> : <Done scan={scan} />}
          </div>
        )}
      </div>
    </>
  );
}

// ---- B: the camera inside the app -----------------------------------------------------------------------------

export function ScanPrototypeB() {
  const scan = useScan();
  const shooting = scan.step === "shoot";
  const sheet = scan.step === "review" || scan.step === "done";
  return (
    <div className="flex flex-1 flex-col">
      <States scan={scan} />
      <header className="flex items-center justify-between gap-3 px-gutter pb-3 pt-2">
        <h1 className="font-display text-headline leading-none">Scan</h1>
        <nav aria-label="Scanmodus" className="flex rounded-full bg-raised p-1 text-small">
          <span
            aria-current="page"
            className="inline-flex h-9 items-center rounded-full bg-surface px-4 font-medium text-ink shadow-raised"
          >
            Eén fles
          </span>
          <Link
            href="/design/prototypes/bulk"
            className="inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-ink-2"
          >
            <StackIcon size={16} />
            Meerdere
          </Link>
        </nav>
      </header>

      {!sheet ? (
        <>
          <Viewfinder
            shot={SHOT}
            state={shooting ? scan.camera : scan.camera === "live" ? "frozen" : scan.camera}
            reading={scan.step === "reading"}
            className="mx-3 min-h-[23rem] flex-1 rounded-[28px] shadow-floating"
          >
            {shooting && (
              <CameraNotice state={scan.camera} onStart={() => scan.setCamera("live")} />
            )}
            {shooting && scan.camera === "live" && (
              <GlassButton
                label="Flits (alleen waar de telefoon het toelaat)"
                pressed={scan.flash}
                onClick={() => scan.setFlash(!scan.flash)}
                className="absolute right-3 top-3"
              >
                <FlashIcon size={20} />
              </GlassButton>
            )}
            {scan.step === "reading" && (
              <ReadingStatus className="absolute bottom-8 left-1/2 -translate-x-1/2" />
            )}
            {shooting && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-6 pb-4 pt-14">
                {scan.camera === "live" && (
                  <p className="text-center text-small font-medium text-white">
                    Zet het etiket in het kader
                  </p>
                )}
                <div className="mt-3 flex items-center justify-between">
                  <GlassButton
                    label="Kies een foto uit je bibliotheek"
                    onClick={scan.shoot}
                    className="size-12"
                  >
                    <GalleryIcon />
                  </GlassButton>
                  <Shutter label="Maak een foto van het etiket" onClick={scan.shoot} />
                  <GlassButton
                    label="Zelf invullen zonder foto"
                    onClick={scan.manual}
                    className="size-12"
                  >
                    <KeyboardIcon />
                  </GlassButton>
                </div>
              </div>
            )}
          </Viewfinder>
          <p className="mx-auto max-w-[20rem] px-gutter py-3 text-center text-caption text-ink-2">
            {PRIVACY}
          </p>
        </>
      ) : (
        <div className="ds-panel-in px-gutter pb-4">
          {/* the photo that was read, kept in sight while you check */}
          <Viewfinder
            shot={SHOT}
            state="frozen"
            guide={false}
            className="-mx-2 mb-5 h-28 rounded-[20px]"
          />
          {scan.step === "review" ? <Review scan={scan} /> : <Done scan={scan} />}
        </div>
      )}
    </div>
  );
}
