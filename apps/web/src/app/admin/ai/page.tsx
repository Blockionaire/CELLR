import { notFound } from "next/navigation";
import {
  compareRecognitionPeriods,
  parseAdminRange,
  type RecognitionPathsSummary,
} from "@cellr/domain";
import { personLimitText } from "../_watch";
import { adminAi, adminRateLimits, getAdminSession } from "@/server/admin/service";
import {
  DayBars,
  Kpi,
  Pill,
  Kpis,
  Notice,
  PageTitle,
  RangeTabs,
  Section,
  Table,
  num,
  pct,
  unavailable,
  usd,
} from "../_ui";

export const dynamic = "force-dynamic";

export default async function AdminAiPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getAdminSession();
  if (!session) notFound();
  const days = parseAdminRange((await searchParams).days);
  const [data, limits] = await Promise.all([adminAi(session, days), adminRateLimits(session)]);
  const blocked = unavailable(data.range);
  const range = typeof data.range === "object" ? data.range : null;
  const s = data.summary;
  const budget = typeof data.budget === "object" ? data.budget : null;
  return (
    <>
      <PageTitle
        title="AI & costs"
        note="Estimated from recorded token usage and the versioned price list: not OpenAI invoices. A call whose cost is unknown (no usage reported) is counted apart, never as free. UTC days."
      >
        <RangeTabs path="/admin/ai" current={days} />
      </PageTitle>
      {blocked || !range || !s ? (
        <Notice>{blocked}</Notice>
      ) : (
        <>
          <Section title="Estimated spend">
            <Kpis>
              <Kpi
                label="Today"
                value={usd(data.today?.knownCostUsdMicro)}
                hint={unknownHint(data.today)}
              />
              <Kpi
                label="Last 7 days"
                value={usd(data.week?.knownCostUsdMicro)}
                hint={unknownHint(data.week)}
              />
              <Kpi
                label="This month"
                value={usd(data.month?.knownCostUsdMicro)}
                hint={unknownHint(data.month)}
              />
              <Kpi
                label={`Unknown cost, ${days} days`}
                value={num(s.unknownCostCalls)}
                hint={`calls · ${usd(s.unknownHeldUsdMicro)} held for them by the budget`}
              />
            </Kpis>
            <div className="mt-4">
              <p className="mb-2 text-caption text-ink-2">Estimated spend per day (known costs)</p>
              <DayBars
                label="Estimated spend per day"
                days={range.by_day.map((d) => ({ day: d.day, value: d.known_cost }))}
                format={(n) => usd(n)}
              />
            </div>
          </Section>
          <Section
            title={`Calls, ${days} days`}
            note="Rates are over calls that reached the provider; calls the budget blocked never did."
          >
            <Kpis>
              <Kpi
                label="Calls"
                value={num(s.calls)}
                hint={`${num(s.blocked)} blocked by the budget`}
              />
              <Kpi label="Succeeded" value={pct(s.successRate)} />
              <Kpi
                label="Failed"
                value={pct(s.failureRate)}
                hint="Errors, invalid output, provider rate limits"
              />
              <Kpi label="Timed out" value={pct(s.timeoutRate)} />
              <Kpi
                label="Average latency"
                value={s.avgLatencyMs === null ? "—" : `${num(s.avgLatencyMs)} ms`}
                hint="Successful calls"
              />
              <Kpi
                label="Tokens in / out"
                value={`${compact(s.tokensIn)} / ${compact(s.tokensOut)}`}
                hint={`${compact(s.tokensCachedIn)} cached input`}
              />
              <Kpi
                label="Web searches"
                value={num(s.webSearches)}
                hint={`${usd(s.searchFeesUsdMicro)} in call fees ($10 / 1 000); search content is inside input tokens`}
              />
            </Kpis>
          </Section>
          <Section
            title={`Recognition cache, ${days} days`}
            note="An identical photo this household confirmed before is recognised without the vision model. Only the very same processed image matches; other photos of the same bottle do not."
          >
            {data.cache ? (
              <Kpis>
                <Kpi label="Vision calls avoided" value={num(data.cache.visionCallsAvoided)} />
                <Kpi label="Cache hits" value={num(data.cache.hits)} />
                <Kpi label="Cache misses" value={num(data.cache.misses)} hint="Read by the model" />
                <Kpi label="Hit rate" value={pct(data.cache.hitRate)} hint="Of scans that looked" />
              </Kpis>
            ) : (
              <p className="text-body text-ink-2">
                Not available yet: run 20261029000021_recognition_cache.sql.
              </p>
            )}
          </Section>
          <Section
            title={`Database-first recognition, ${days} days`}
            note="Scan photos by the path that answered them: the identical-photo cache, the label text read on the phone and matched exactly to a catalogue wine, or the vision model. Measured per scan; the saving multiplies the calls avoided by the measured average cost of a label read in the same period (an estimate). Label text is never stored."
          >
            {data.paths ? (
              <>
                <Kpis>
                  <Kpi
                    label="Vision calls avoided"
                    value={num(data.paths.visionCallsAvoided)}
                    hint={`${num(data.paths.cacheHits)} photo cache · ${num(data.paths.textHits)} label text · ${num(data.paths.recordHits)} source record`}
                  />
                  <Kpi
                    label="Estimated saving"
                    value={usd(data.paths.estimatedSavingsUsdMicro)}
                    hint={
                      data.paths.vision.avgCostUsdMicro === null
                        ? "No costed label read in this period"
                        : `at ${usd(data.paths.vision.avgCostUsdMicro)} per label read (${num(data.paths.vision.costedCalls)} measured)`
                    }
                  />
                  <Kpi
                    label="Read by the model"
                    value={pct(data.paths.fallbackRate)}
                    hint={`${num(data.paths.readByModel)} of ${num(data.paths.scans)} scans (or filled in by hand)`}
                  />
                  <Kpi
                    label="Label text matched"
                    value={pct(data.paths.textHitRate)}
                    hint={`${num(data.paths.textHits)} of ${num(data.paths.textAttempts)} with text · ${num(data.paths.noText)} without text`}
                  />
                </Kpis>
                <div className="mt-4">
                  <Kpis>
                    <Kpi
                      label="Phone OCR, matched"
                      value={ms(data.paths.ocrMs.hit)}
                      hint={`p50 ${ms(data.paths.ocrMs.p50)} · p90 ${ms(data.paths.ocrMs.p90)} (all)`}
                    />
                    <Kpi
                      label="Phone OCR, not matched"
                      value={ms(data.paths.ocrMs.miss)}
                      hint={`Added before the model call · ${ms(data.paths.ocrMs.cacheHit)} before a photo-cache hit (not needed)`}
                    />
                    <Kpi
                      label="Catalogue lookup"
                      value={ms(data.paths.lookupMs.avg)}
                      hint={`p90 ${ms(data.paths.lookupMs.p90)} (server)`}
                    />
                    <Kpi
                      label="Vision label read"
                      value={ms(data.paths.vision.avgMs)}
                      hint={`p90 ${ms(data.paths.vision.p90Ms)} · ${num(data.paths.vision.calls)} calls`}
                    />
                  </Kpis>
                </div>
                <div className="mt-4">
                  <Kpis>
                    <Kpi
                      label="Text matches saved"
                      value={num(data.paths.savedMatches)}
                      hint={`${num(data.paths.outcomes.unsaved)} not (yet) added`}
                    />
                    <Kpi
                      label="Saved as proposed"
                      value={num(data.paths.outcomes.accepted)}
                      hint={`${num(data.paths.outcomes.yearFilled)} more with a year filled in`}
                    />
                    <Kpi
                      label="Year corrected"
                      value={pct(data.paths.yearCorrectionRate)}
                      hint={`${num(data.paths.outcomes.yearChanged)} saved with another year (OCR)`}
                    />
                    <Kpi
                      label="Rejected"
                      value={pct(data.paths.rejectionRate)}
                      hint={`${num(data.paths.outcomes.differentWine)} saved as another wine`}
                    />
                  </Kpis>
                </div>
              </>
            ) : (
              <p className="text-body text-ink-2">
                Not available yet: run 20261108000031_label_text_recognition.sql.
              </p>
            )}
          </Section>
          {data.paths && <ScanRoutes paths={data.paths} before={data.pathsBefore} days={days} />}
          <Section
            title={`Shared wine profiles, ${days} days`}
            note="A wine profile researched once for a catalogue wine is reused by other households for the same vintage and language. A household's own wines always keep a private profile and are not counted here."
          >
            {data.shared ? (
              <Kpis>
                <Kpi label="Research calls avoided" value={num(data.shared.researchCallsAvoided)} />
                <Kpi
                  label="Research calls made"
                  value={data.shared.researchCalls === null ? "—" : num(data.shared.researchCalls)}
                  hint="wine_insight, all wines"
                />
                <Kpi label="Cache hits" value={num(data.shared.hits)} />
                <Kpi label="Cache misses" value={num(data.shared.misses)} hint="Researched" />
                <Kpi label="Hit rate" value={pct(data.shared.hitRate)} hint="Of catalogue wines" />
                <Kpi
                  label="Shared profiles"
                  value={num(data.shared.sharedProfiles)}
                  hint={`${num(data.shared.reviewDue)} older than 12 months (review; never refreshed by themselves)`}
                />
              </Kpis>
            ) : (
              <p className="text-body text-ink-2">
                Not available yet: run 20261030000022_shared_wine_profiles.sql.
              </p>
            )}
          </Section>
          <Section
            title="Wine catalogue"
            note="The shared, curated catalogue (canonical wines). Only its wines can reuse shared profiles. Filled with catalog_import (docs/CATALOG.md); never from household data."
          >
            {data.catalog ? (
              <Kpis>
                <Kpi label="Producers" value={num(data.catalog.producers)} />
                <Kpi
                  label="Wines"
                  value={num(data.catalog.wines)}
                  hint={`${num(data.catalog.aliases)} aliases`}
                />
                <Kpi label="Vintages" value={num(data.catalog.vintages)} />
                <Kpi
                  label={`New bottles on catalogue wines, ${days} days`}
                  value={pct(data.catalog.share)}
                  hint={`${num(data.catalog.bottles_catalog)} catalogue · ${num(data.catalog.bottles_private)} own wines`}
                />
                <Kpi
                  label={`Own wines created, ${days} days`}
                  value={num(data.catalog.private_wines_created)}
                  hint="Wines not (yet) in the catalogue"
                />
              </Kpis>
            ) : (
              <p className="text-body text-ink-2">
                Not available yet: run 20261031000023_catalog_activation.sql.
              </p>
            )}
          </Section>
          <Section title="By task">
            <SplitTable rows={range.by_task} />
          </Section>
          <Section
            title="By model"
            note="The model that answered (a dated snapshot when the provider said so)."
          >
            <SplitTable rows={range.by_model} />
          </Section>
          <Section
            title="Platform budget"
            note="As the budget guard counts it: recorded usage (its cost, or its hold when unknown) plus holds of calls still in flight or never recorded. A hold is removed once its usage is recorded, so nothing is counted twice. This is an application guard, not a provider spending cap: set a hard limit in the OpenAI dashboard as well."
          >
            {budget ? (
              <Kpis>
                <BudgetKpi label="Today" use={budget.day} />
                <BudgetKpi label="This month" use={budget.month} />
                <Kpi
                  label="One person, today"
                  value={usd(data.person.most)}
                  hint={
                    data.person.most === null
                      ? "Unknown: needs 20270111000092_open_signup_guards.sql"
                      : `The most one person used today, never who. Per person: ${personLimitText(data.person.limits)}`
                  }
                />
                <Kpi label="Outstanding holds" value={num(budget.openHolds)} hint="This month" />
              </Kpis>
            ) : (
              <Notice>{unavailable(data.budget)}</Notice>
            )}
          </Section>
        </>
      )}
      <RateLimitsSection limits={limits} />
    </>
  );
}

/**
 * The per-person limits (technical safety limits, the same for every plan, and the scan allowance per plan) and how
 * much of each was used in the last hour. Shown whatever the AI figures above could read.
 */
function RateLimitsSection({ limits }: { limits: Awaited<ReturnType<typeof adminRateLimits>> }) {
  const per = (s: number) => (s % 3600 === 0 ? `${s / 3600} h` : `${s} s`);
  return (
    <Section
      title="Per-person limits"
      note="Technical safety limits: they stop a script or a runaway loop, not a person using the app. Counted per person in a sliding window; a refusal is free. The AI budget above still caps the platform's spend. Use is over the last hour, for hourly limits only; 'Busiest' is the most one person used, never who. When the scan allowance differs per plan, both rows show the same shared bucket's use."
    >
      {limits.usage !== "ok" && (
        <div className="mb-3">
          <Notice>{unavailable(limits.usage) ?? "The use of each limit could not be read."}</Notice>
        </div>
      )}
      <Table
        caption="Per-person limits and their use in the last hour"
        head={[
          { label: "Limit" },
          { label: "Max", numeric: true },
          { label: "Window" },
          { label: "Set by" },
          { label: "Calls", numeric: true },
          { label: "People", numeric: true },
          { label: "Busiest", numeric: true },
        ]}
        rows={limits.rows.map((r) => ({
          key: `${r.bucket}:${r.plan ?? "all"}`,
          testId: `limit-${r.bucket}${r.plan ? `-${r.plan}` : ""}`,
          cells: [
            r.plan ? `${r.bucket} (${r.plan})` : r.bucket,
            num(r.limit),
            per(r.windowSeconds),
            r.source === "code" ? "default" : <code key="env">{r.source}</code>,
            r.calls === null ? "–" : num(r.calls),
            r.people === null ? "–" : num(r.people),
            r.busiest === null ? (
              "–"
            ) : (
              <span key="busiest">
                {num(r.busiest)}{" "}
                {r.busiestShare !== null && r.busiestShare >= 0.8 ? (
                  <Pill tone="warn">{pct(r.busiestShare)}</Pill>
                ) : (
                  <span className="text-ink-2">{pct(r.busiestShare)}</span>
                )}
              </span>
            ),
          ],
        }))}
      />
    </Section>
  );
}

const compact = (n: number) =>
  n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });

function unknownHint(s: { unknownCostCalls: number } | null) {
  return s && s.unknownCostCalls > 0
    ? `+ ${num(s.unknownCostCalls)} calls with unknown cost`
    : "Estimate";
}

function BudgetKpi({
  label,
  use,
}: {
  label: string;
  use: {
    recorded: number;
    held: number;
    total: number;
    limit: number | null;
    share: number | null;
  };
}) {
  return (
    <Kpi
      label={`${label}: ${use.limit === null ? "no limit set" : `limit ${usd(use.limit)}`}`}
      value={usd(use.total)}
      hint={`${usd(use.recorded)} recorded + ${usd(use.held)} held${use.share === null ? "" : ` · ${pct(use.share)} of limit`}`}
    />
  );
}

function SplitTable({
  rows,
}: {
  rows: ReadonlyArray<{
    key: string;
    calls: number;
    ok: number;
    known_cost: number;
    unknown_calls: number;
    web_searches: number;
    tokens_in: number;
    tokens_out: number;
  }>;
}) {
  return (
    <Table
      head={[
        { label: "Name" },
        { label: "Calls", numeric: true },
        { label: "Succeeded", numeric: true },
        { label: "Estimated cost", numeric: true },
        { label: "Unknown cost", numeric: true },
        { label: "Searches", numeric: true },
        { label: "Tokens in / out", numeric: true },
      ]}
      rows={rows.map((r) => ({
        key: r.key,
        cells: [
          r.key,
          num(r.calls),
          num(r.ok),
          usd(r.known_cost),
          num(r.unknown_calls),
          num(r.web_searches),
          `${compact(r.tokens_in)} / ${compact(r.tokens_out)}`,
        ],
      }))}
    />
  );
}

const ms = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : `${num(Math.round(n))} ms`;

const PATH_LABEL: Record<string, string> = {
  photo_cache: "Photo cache",
  label_text: "Label text → CELLR wine",
  label_record: "Label text → source record",
  vision: "Vision model (or unread)",
  unknown: "Not reported",
  other: "Other (unrecognised value)",
};

const points = (d: number | null) =>
  d === null ? "—" : `${d > 0 ? "+" : ""}${(d * 100).toFixed(1)} pt`;
const msDelta = (d: number | null) =>
  d === null ? "—" : `${d > 0 ? "+" : ""}${num(Math.round(d))} ms`;

/**
 * The scan's recognition routes and speed (C5): photo-to-proposal time as the app reports it (analytics: numbers and
 * fixed path words only), the record path's results, and this period against the one before it. Aggregates only.
 */
function ScanRoutes({
  paths,
  before,
  days,
}: {
  paths: RecognitionPathsSummary;
  before: RecognitionPathsSummary | null;
  days: number;
}) {
  const e = paths.endToEnd;
  const compare = compareRecognitionPeriods(paths, before);
  return (
    <Section
      title={`Scan routes and speed, ${days} days`}
      note="Time from photo to proposal is measured on the phone and reported with the scan's analytics event (numbers only; people with Do Not Track send none). Source records are proposed only with the scan_record_text switch and a source shown to people; they are suggestions for a new wine, never an identity. Measured figures and estimates are labelled."
    >
      <Kpis>
        <Kpi
          label="Photo → proposal, p50"
          value={ms(e?.p50Ms)}
          hint={
            e
              ? `p90 ${ms(e.p90Ms)} · p95 ${ms(e.p95Ms)} · mean ${ms(e.avgMs)} (measured, ${num(e.timed)} readings)`
              : "Not reported yet"
          }
        />
        <Kpi
          label="Of which phone OCR / request"
          value={e ? `${ms(e.ocrAvgMs)} / ${ms(e.requestAvgMs)}` : "—"}
          hint="Means; the request includes upload, lookups and the model when asked"
        />
        <Kpi
          label="Source record proposed"
          value={pct(paths.recordHitRate)}
          hint={`${num(paths.recordHits)} of ${num(paths.textAttempts)} with text · ${num(paths.recordHitsWithYear)} with a year read`}
        />
        <Kpi
          label="Label reads: measured cost / estimated saving"
          value={`${usd(paths.measuredVisionCostUsdMicro)} / ${usd(paths.estimatedSavingsUsdMicro)}`}
          hint={`Measured: ${num(paths.vision.costedCalls)} costed reads · Estimate: ${num(paths.visionCallsAvoided)} reads avoided at the measured average`}
        />
      </Kpis>
      <div className="mt-4">
        <Kpis>
          <Kpi
            label="Record proposals saved"
            value={num(paths.recordSaved)}
            hint={`${num(paths.recordOutcomes.accepted)} as proposed · ${num(paths.recordOutcomes.yearFilled)} year filled in · ${num(paths.recordOutcomes.unsaved)} not (yet) added`}
          />
          <Kpi
            label="Record proposal rejected"
            value={pct(paths.recordRejectionRate)}
            hint={`${num(paths.recordOutcomes.differentWine)} saved as another wine`}
          />
          <Kpi
            label="Record proposal, year corrected"
            value={pct(paths.recordYearCorrectionRate)}
            hint={`${num(paths.recordOutcomes.yearChanged)} saved with another year (OCR)`}
          />
        </Kpis>
      </div>
      {e && (
        <div className="mt-4">
          <Table
            caption="Photo to proposal by route (measured on the phone)"
            head={[
              { label: "Route" },
              { label: "Readings", numeric: true },
              { label: "p50", numeric: true },
              { label: "p90", numeric: true },
            ]}
            rows={Object.entries(e.byPath).map(([k, v]) => ({
              key: k,
              cells: [PATH_LABEL[k] ?? k, num(v?.n ?? 0), ms(v?.p50Ms), ms(v?.p90Ms)],
            }))}
          />
        </div>
      )}
      {compare && (
        <div className="mt-4">
          <Table
            caption={`This period against the ${days} days before it`}
            head={[
              { label: "Measure" },
              { label: "Before", numeric: true },
              { label: "Now", numeric: true },
              { label: "Change", numeric: true },
            ]}
            rows={[
              {
                key: "scans",
                cells: ["Scans", num(compare.scans.before), num(compare.scans.now), "—"],
              },
              {
                key: "fallback",
                cells: [
                  "Read by the model",
                  pct(compare.fallbackRate.before),
                  pct(compare.fallbackRate.now),
                  points(compare.fallbackRate.delta),
                ],
              },
              {
                key: "p50",
                cells: [
                  "Photo → proposal, p50",
                  ms(compare.p50Ms.before),
                  ms(compare.p50Ms.now),
                  msDelta(compare.p50Ms.delta),
                ],
              },
              {
                key: "p90",
                cells: [
                  "Photo → proposal, p90",
                  ms(compare.p90Ms.before),
                  ms(compare.p90Ms.now),
                  msDelta(compare.p90Ms.delta),
                ],
              },
              {
                key: "rejected",
                cells: [
                  "Label-text match rejected",
                  pct(compare.rejectionRate.before),
                  pct(compare.rejectionRate.now),
                  points(compare.rejectionRate.delta),
                ],
              },
            ]}
          />
        </div>
      )}
    </Section>
  );
}
