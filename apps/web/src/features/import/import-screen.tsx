"use client";

import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import {
  ERROR_MESSAGES,
  IMPORTED_BEFORE,
  parseWijnkelderBackup,
  profileLanguage,
  skippedCode,
  slimBackupTooBig,
  slimWijnkelderBackup,
  type EarlierImport,
  type ImportOutcome,
  type ImportReport,
  type ScoreScale,
  type WijnkelderBackup,
} from "@cellr/domain";
import { ApiError, errorMessage } from "@/lib/api";
import { randomId } from "@/lib/random-id";
import { Button, buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { FileButton } from "@/ui/file-button";
import { PageHeader } from "@/ui/page-header";
import { Segmented } from "@/ui/segmented";
import { useImportWijnkelder } from "./hooks";
import { reviewBackup, type Reviewed } from "./review";

type Stage =
  { name: "pick" } | ({ name: "review" } & ReviewStage) | { name: "done"; outcome: ImportOutcome };

interface ReviewStage {
  backup: WijnkelderBackup;
  file: string;
  report: ImportReport;
  /**
   * This one import: made up once per chosen file and sent with every try, so that a try after a lost answer brings
   * nothing in a second time.
   */
  key: string;
  /** Null: this server cannot tell a repeated import from a first one. */
  once: ImportOutcome["once"] | null;
  household: Reviewed["household"];
  here: Reviewed["here"];
  /** The person ticked that this file may come in although it, or bottles of it, are here already. */
  again: boolean;
}

const SCALES: readonly ScoreScale[] = [5, 10, 100];

/**
 * Moving house in three calm steps: choose the backup file from the old Wijnkelder app, read exactly what
 * would be brought over (and what could not be understood), then confirm. Nothing is written before that.
 */
export function ImportScreen() {
  const t = useTranslations("import");
  const te = useTranslations();
  const run = useImportWijnkelder();
  const language = profileLanguage(useLocale());
  const [stage, setStage] = useState<Stage>({ name: "pick" });
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const message = (e: unknown) => errorMessage(e, (k) => te(k), ERROR_MESSAGES);
  /** Another household is active by now: this review was not made for it, so the file is chosen again. */
  const failed = (e: unknown) => {
    setError(message(e));
    if (e instanceof ApiError && e.code === "HOUSEHOLD_CHANGED") setStage({ name: "pick" });
  };

  async function choose(file: File) {
    setError(null);
    setReading(true);
    try {
      const parsed = parseWijnkelderBackup(await file.text());
      if (!parsed.ok) return setError(t(parsed.error === "not-json" ? "notJson" : "notWijnkelder"));
      const backup = slimWijnkelderBackup(parsed.backup);
      if (slimBackupTooBig(backup)) return setError(t("tooBig"));
      const { outcome, household, here } = await reviewBackup(backup, language);
      setStage({
        name: "review",
        backup,
        file: file.name,
        report: outcome.report,
        key: randomId(),
        once: outcome.once ?? null,
        household,
        here,
        again: false,
      });
    } catch (e) {
      failed(e);
    } finally {
      setReading(false);
    }
  }

  async function rescale(scoreScale: ScoreScale) {
    if (stage.name !== "review") return;
    setError(null);
    try {
      const { backup, household } = stage;
      const outcome = await run.mutateAsync({
        backup,
        dryRun: true,
        scoreScale,
        language,
        household,
      });
      setStage({ ...stage, report: outcome.report });
    } catch (e) {
      failed(e);
    }
  }

  async function confirm() {
    if (stage.name !== "review") return;
    setError(null);
    const { backup, report, key, once, again, household } = stage;
    const scale = report.scoreScale ? { scoreScale: report.scoreScale } : {};
    try {
      const outcome = await run.mutateAsync({
        backup,
        dryRun: false,
        ...scale,
        language,
        idempotencyKey: key,
        household,
        ...(once?.earlier && again ? { again: once.earlier.key } : {}),
      });
      setStage({ name: "done", outcome });
    } catch (e) {
      failed(e);
      // It came in meanwhile (another tab, another member): show that one, and ask again.
      if (e instanceof ApiError && e.serverMessage === IMPORTED_BEFORE) {
        const now = await run
          .mutateAsync({ backup, dryRun: true, ...scale, language, household })
          .catch(() => null);
        if (now) setStage({ ...stage, once: now.once ?? null, again: false });
      }
    }
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      {stage.name === "pick" && (
        <div className="flex flex-col gap-5">
          <ol className="flex flex-col gap-4 rounded-card bg-surface p-5 text-body text-ink-2 shadow-raised ring-1 ring-hairline">
            {(["step1", "step2", "step3"] as const).map((key, i) => (
              <li key={key} className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-full bg-raised font-display text-title text-accent-fg tnum"
                >
                  {i + 1}
                </span>
                <span className="pt-0.5">{t(key)}</span>
              </li>
            ))}
          </ol>
          <FileButton
            accept=".json,application/json"
            variant="primary"
            size="lg"
            block
            disabled={reading}
            onFile={choose}
          >
            {reading ? t("reading") : t("choose")}
          </FileButton>
          <p className="text-center text-small text-ink-3">{t("privacy")}</p>
          {error && (
            <p role="alert" className="text-center text-small text-danger">
              {error}
            </p>
          )}
        </div>
      )}

      {stage.name === "review" && (
        <Review
          report={stage.report}
          once={stage.once}
          here={stage.here}
          again={stage.again}
          onAgain={(again) => setStage({ ...stage, again })}
          file={stage.file}
          busy={run.isPending}
          error={error}
          onScale={rescale}
          onConfirm={confirm}
          onBack={() => {
            setError(null);
            setStage({ name: "pick" });
          }}
        />
      )}

      {stage.name === "done" && <Done outcome={stage.outcome} />}
    </div>
  );
}

export function Review({
  report,
  once,
  here,
  again,
  onAgain,
  file,
  busy,
  error,
  onScale,
  onConfirm,
  onBack,
}: {
  report: ImportReport;
  once: ReviewStage["once"];
  here: ReviewStage["here"];
  again: boolean;
  onAgain: (again: boolean) => void;
  file: string;
  busy: boolean;
  error: string | null;
  onScale: (scale: ScoreScale) => void;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const t = useTranslations("import");
  const { counts } = report;
  const wishes = counts.wishes ?? 0;
  const nothing = counts.bottlesInCellar + counts.bottlesOpened + wishes === 0;
  const earlier = once?.earlier ?? null;
  const asks = earlier !== null || here.already > 0;

  return (
    <div className="flex flex-col gap-5">
      <section
        aria-labelledby="import-found"
        className="rounded-card bg-surface shadow-raised ring-1 ring-hairline p-5"
      >
        <h2
          id="import-found"
          className="text-caption font-medium uppercase tracking-[0.14em] text-bronze"
        >
          {t("found", { file })}
        </h2>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3">
          <Count label={t("countBottles")} value={counts.bottlesInCellar} />
          <Count label={t("countWines")} value={counts.wines} />
          <Count label={t("countOpened")} value={counts.bottlesOpened} />
          <Count label={t("countPlaces")} value={counts.units} />
          <Count label={t("countTastings")} value={counts.tastings} />
          <Count label={t("countFavorites")} value={counts.favorites} />
          <Count label={t("countWishes")} value={wishes} />
          <Count label={t("countValues")} value={counts.values ?? 0} />
        </dl>
        {counts.unplaced > 0 && (
          <p className="mt-4 text-small text-ink-2">{t("unplaced", { count: counts.unplaced })}</p>
        )}
      </section>

      {report.scoreScale !== null && counts.tastings > 0 && (
        <section className="rounded-card bg-surface shadow-raised ring-1 ring-hairline p-5">
          <p className="mb-3 text-body">{t("scaleQuestion")}</p>
          <Segmented
            label={t("scaleLabel")}
            value={`${report.scoreScale}`}
            onChange={(v) => onScale(Number(v) as ScoreScale)}
            options={SCALES.map((s) => ({ value: `${s}`, label: t("scaleOption", { max: s }) }))}
          />
          <p className="mt-3 text-small text-ink-3">{t("scaleHint")}</p>
        </section>
      )}

      {report.warnings.length > 0 && (
        <Notes title={t("warningsTitle")}>
          {report.warnings.map((w) => (
            <li key={w.code}>{t(`warning.${w.code}`, { count: w.count, example: w.example })}</li>
          ))}
        </Notes>
      )}
      {report.skipped.length > 0 && (
        <Notes title={t("skippedTitle")}>
          {report.skipped.map((s) => (
            <li key={skippedCode(s)}>{t(`skipped.${skippedCode(s)}`, { example: s.example })}</li>
          ))}
        </Notes>
      )}
      {!nothing && (
        <Notes title={t("notOverTitle")}>
          <li>{t("notOver")}</li>
        </Notes>
      )}

      {asks && !nothing && (
        <Before earlier={earlier} here={here} again={again} busy={busy} onAgain={onAgain} />
      )}

      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-3">
        <Button
          size="lg"
          block
          onClick={onConfirm}
          loading={busy}
          disabled={nothing || (asks && !again)}
        >
          {nothing ? t("nothingToBring") : t("confirm")}
        </Button>
        <Button variant="ghost" size="lg" block onClick={onBack} disabled={busy}>
          {t("chooseOther")}
        </Button>
        {!nothing && !(asks && once) && (
          <p className="text-center text-small text-ink-3">{t(once ? "safeAgain" : "onlyOnce")}</p>
        )}
      </div>
    </div>
  );
}

/**
 * This file came in before: when, and by whom (you, or someone else here). Or the server knows nothing of it, but its
 * bottles stand in the cellar already. Either way with the tick without which nothing is sent.
 */
function Before({
  earlier,
  here,
  again,
  busy,
  onAgain,
}: {
  earlier: EarlierImport | null;
  here: ReviewStage["here"];
  again: boolean;
  busy: boolean;
  onAgain: (again: boolean) => void;
}) {
  const t = useTranslations("import");
  const format = useFormatter();
  return (
    <section
      aria-labelledby="import-earlier"
      className="rounded-card bg-surface p-5 shadow-raised ring-1 ring-hairline"
    >
      <h2 id="import-earlier" className="text-body font-medium text-ink">
        {t(earlier ? "earlier.title" : "here.title")}
      </h2>
      <p className="mt-2 text-small text-ink-2">
        {earlier
          ? t(earlier.mine ? "earlier.mine" : "earlier.other", {
              date: format.dateTime(new Date(earlier.at), { dateStyle: "long" }),
              count: earlier.counts.bottles + earlier.counts.opened,
            })
          : t("here.already", { already: here.already, count: here.of })}{" "}
        {t("earlier.twice")}
      </p>
      <label className="mt-4 flex items-start gap-3 rounded-[16px] bg-raised p-3 text-small text-ink">
        <input
          type="checkbox"
          checked={again}
          disabled={busy}
          onChange={(e) => onAgain(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent-fg)]"
        />
        <span>{t(earlier ? "earlier.accept" : "here.accept")}</span>
      </label>
    </section>
  );
}

export function Done({ outcome }: { outcome: ImportOutcome }) {
  const t = useTranslations("import");
  const { written, report, ownCopies = 0 } = outcome;
  const { wishes = 0, values = 0 } = written ?? {};
  // What the file had beyond what came in was here already: a wish or an own value is never replaced.
  const kept = (report.counts.wishes ?? 0) + (report.counts.values ?? 0) - wishes - values;
  return (
    <div role="status" className="flex flex-col gap-5">
      <section className="rounded-card bg-surface shadow-raised ring-1 ring-hairline p-6 text-center">
        <h2 className="font-display text-headline">{t("doneTitle")}</h2>
        {written && written.bottles + written.opened > 0 && (
          <p className="mt-2 text-body text-ink-2">
            {t("doneBody", {
              bottles: written.bottles,
              opened: written.opened,
              tastings: written.tastings,
            })}
          </p>
        )}
        {written && wishes + values + kept > 0 && (
          <p className="mt-2 text-small text-ink-2">
            {[
              wishes > 0 && t("doneWishes", { count: wishes }),
              values > 0 && t("doneValues", { count: values }),
              kept > 0 && t("doneKept", { count: kept }),
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}
      </section>
      {ownCopies > 0 && (
        <p className="rounded-card bg-raised p-4 ring-1 ring-hairline text-small text-ink-2">
          {t("doneOwn", { count: ownCopies })}
        </p>
      )}
      {written?.tastingsSkipped && (
        <p className="rounded-card bg-raised p-4 ring-1 ring-hairline text-small text-ink-2">
          {t("tastingsSkipped")}
        </p>
      )}
      <Link
        href="/cellar"
        className={buttonStyles({ variant: "primary", size: "lg", block: true })}
      >
        {t("openCellar")}
      </Link>
    </div>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-small text-ink-2">{label}</dt>
      <dd className={cn("font-display text-headline tnum", value === 0 && "text-ink-3")}>
        {value}
      </dd>
    </div>
  );
}

function Notes({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-card bg-surface shadow-raised ring-1 ring-hairline p-5">
      <h2 className="mb-3 text-caption font-medium uppercase tracking-[0.14em] text-bronze">
        {title}
      </h2>
      <ul className="flex list-disc flex-col gap-2 pl-5 text-small text-ink-2">{children}</ul>
    </section>
  );
}
