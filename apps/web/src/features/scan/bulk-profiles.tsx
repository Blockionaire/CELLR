"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { WineConsentCard } from "@/features/ai-consent/wine";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { addedWines, type EnrichmentEntry, type EnrichmentView } from "./enrichment";
import type { QueueItem } from "./queue";
import { useBatchEnrichment } from "./use-enrichment";

/**
 * THE PROFILES OF A FINISHED BATCH, on the completion screen: which of the wines just added have their AI profile,
 * which are being written, and the one decision that costs something ("Write N profiles"). The rules are in
 * enrichment.ts; this only shows them.
 *
 * Mounted as `<BulkProfiles scope={scope} items={items} />`: `scope` is the batch's own (`<userId>:<householdId>`),
 * `items` the batch's photos. It draws nothing until the batch has added a wine, and nothing where profiles are not
 * switched on.
 */
export function BulkProfiles({
  scope,
  items,
}: {
  /** `<userId>:<householdId>`, as the batch itself is kept under. */
  scope: string;
  items: readonly Pick<QueueItem, "status" | "added">[];
}) {
  const added = useMemo(() => addedWines(items), [items]);
  const { start, stop, retry, ...view } = useBatchEnrichment({ scope, added });
  return <BulkProfilesView view={view} onStart={start} onStop={stop} onRetry={retry} />;
}

const HALT = {
  limit: "limit",
  "share-day": "shareDay",
  "share-month": "shareMonth",
  unavailable: "unavailable",
  offline: "offline",
  "ai-off": "aiOff",
  consent: "consent",
  error: "error",
} as const;

/** The section itself, from a view of the queue: no data fetching, so it can be drawn in a test. */
export function BulkProfilesView({
  view,
  onStart,
  onStop,
  onRetry,
}: {
  view: EnrichmentView;
  onStart: () => void;
  onStop: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations("bulkProfiles");
  if (view.total === 0) return null;
  const pending = view.entries.filter((e) => e.state === "pending" && !e.server).length;
  const idle = view.phase === null && !view.elsewhere;
  const off = view.halt === "ai-off";
  // Stopped because the person has not allowed the AI: asked below; allowing it goes on with what waits.
  const consent = view.halt === "consent";
  // Something stopped or failed: the person can ask once more. Otherwise, what is missing can be asked for.
  const canRetry = idle && !off && !consent && (view.failed > 0 || view.halt !== null);
  const canWrite = idle && !off && !consent && !canRetry && view.missing > 0;

  const status = off
    ? t("halt.aiOff")
    : view.elsewhere
      ? t("elsewhere")
      : view.phase === "writing"
        ? t("writing", { available: view.available, total: view.total })
        : view.phase === "checking"
          ? t("checking")
          : view.halt
            ? t(`halt.${HALT[view.halt]}`)
            : view.available === view.total
              ? t("allReady", { count: view.total })
              : t("summary", { available: view.available, total: view.total });

  return (
    <section
      aria-labelledby="bulk-profiles-title"
      data-testid="bulk-profiles"
      data-phase={view.phase ?? "idle"}
      className="flex w-full flex-col gap-3 rounded-card bg-surface p-4 text-left shadow-raised ring-1 ring-hairline"
    >
      <div>
        <h2 id="bulk-profiles-title" className="font-display text-title text-ink">
          {t("title")}
        </h2>
        {/* The one live region of the section: where the queue stands, said once per change. */}
        <p
          role="status"
          className="mt-1 text-small text-ink-2 tnum"
          data-testid="bulk-profiles-status"
        >
          {status}
        </p>
      </div>

      {!off && (
        <ul aria-label={t("list")} className="flex flex-col divide-y divide-hairline">
          {view.entries.map((entry) => (
            <Row key={entry.vintageId} entry={entry} />
          ))}
        </ul>
      )}

      {consent && idle && (
        <WineConsentCard
          refused
          className="shadow-none ring-0 p-0"
          onAnswer={(given) => {
            if (given) onRetry();
          }}
        />
      )}

      {view.serverWriting > 0 && (
        <p className="text-small text-ink-2 text-pretty" data-testid="bulk-profiles-server">
          {t("serverWriting", { count: view.serverWriting })}
        </p>
      )}

      {canWrite && (
        <p className="text-small text-ink-2 text-pretty" data-testid="bulk-profiles-ask">
          {t("ask", { count: view.missing })}
        </p>
      )}

      {(view.phase === "writing" || canRetry || canWrite) && (
        <div className="flex flex-wrap items-center gap-2">
          {view.phase === "writing" ? (
            <Button variant="ghost" onClick={onStop} data-testid="bulk-profiles-stop">
              {t("stop")}
            </Button>
          ) : canRetry ? (
            <Button variant="secondary" onClick={onRetry} data-testid="bulk-profiles-retry">
              {t("retry")}
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={onStart} data-testid="bulk-profiles-write">
                {t("write", { count: view.missing })}
              </Button>
              {pending > 0 && (
                <Button variant="ghost" onClick={onStop} data-testid="bulk-profiles-not-now">
                  {t("notNow")}
                </Button>
              )}
            </>
          )}
        </div>
      )}

      {!off && view.available < view.total && (
        <p className="text-caption text-ink-2 text-pretty">{t("later")}</p>
      )}
    </section>
  );
}

function Row({ entry }: { entry: EnrichmentEntry }) {
  const t = useTranslations("bulkProfiles");
  const reason =
    entry.reason === "ai-off" || entry.reason === "consent" || entry.reason === null
      ? "error"
      : entry.reason;
  const label = entry.server
    ? t("state.server")
    : entry.state === "failed"
      ? t(`state.failed.${reason}`)
      : t(`state.${entry.state}`);
  return (
    <li data-testid="bulk-profile-row" data-state={entry.state}>
      {/* The whole row leads to the wine's page, where a profile can always be asked for. */}
      <Link
        href={`/cellar/${entry.vintageId}`}
        className="flex min-h-11 items-center justify-between gap-4 py-2"
      >
        <span className="min-w-0 truncate text-body text-ink">
          {entry.year === null
            ? entry.wine
            : t("wine", { wine: entry.wine, year: String(entry.year) })}
        </span>
        <span
          className={cn(
            "shrink-0 text-small tnum",
            entry.state === "available" ? "text-ink" : "text-ink-2",
            (entry.state === "working" || entry.server) && "motion-safe:animate-pulse",
          )}
        >
          {label}
        </span>
      </Link>
    </li>
  );
}
