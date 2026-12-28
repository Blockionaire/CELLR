import "server-only";
import { buildStats, cellarFigures, countsIn, valueOverTime, type StatsView } from "@cellr/domain";
import type {
  ActiveHousehold,
  BottleHistory,
  InventoryRow,
  OpenedRow,
} from "@/server/cellar/types";

export interface StatsDeps {
  household: () => Promise<ActiveHousehold>;
  rows: (householdId: string) => Promise<InventoryRow[]>;
  opened: (householdId: string) => Promise<OpenedRow[]>;
  scores: (householdId: string) => Promise<Array<{ vintageId: string; score: number }>>;
  values: (
    householdId: string,
  ) => Promise<Array<{ vintageId: string; valueCents: number; currency?: string | null }>>;
  /** For the value over time, and for spending and pace; absent = not shown. */
  spans?: (householdId: string) => Promise<BottleHistory[]>;
  valuations?: (
    householdId: string,
  ) => Promise<
    Array<{ vintageId: string; cents: number; valuedAt: string; currency?: string | null }>
  >;
  ownValues?: (householdId: string) => Promise<Map<string, number>>;
  now?: () => Date;
}

/** The cellar in numbers: worked out from what the household already keeps, as the person asking sees it. */
export function createStatsService(deps: StatsDeps) {
  return {
    async overview(): Promise<StatsView> {
      const { id, currency } = await deps.household();
      const now = (deps.now ?? (() => new Date()))();
      const [rows, opened, scores, values, spans, points, own] = await Promise.all([
        deps.rows(id),
        deps.opened(id),
        deps.scores(id),
        deps.values(id),
        deps.spans?.(id) ?? [],
        deps.valuations?.(id) ?? [],
        deps.ownValues?.(id) ?? new Map<string, number>(),
      ]);
      const stats = buildStats({
        bottles: rows,
        opened,
        scores,
        values,
        // Totals are in the household's currency, and count only amounts in it (money.ts).
        currency,
        now,
      });
      // A value without a currency is the household's own, which is a value of whatever bottles they have (worth.ts).
      const isOwn = (v: { currency?: string | null }) => (v.currency ?? null) === null;
      return {
        ...stats,
        ...(deps.spans
          ? {
              figures: cellarFigures({
                bottles: rows,
                lives: spans.flatMap((s) => s.life ?? []),
                values,
                currency,
                now,
              }),
            }
          : {}),
        // The same rule over time: a value looked up in another currency is not counted (money.ts).
        valueByMonth: valueOverTime({
          spans,
          points: points.filter((p) => countsIn(currency, p.currency)),
          own: new Map([
            ...own,
            ...values.filter(isOwn).map((v) => [v.vintageId, v.valueCents] as const),
          ]),
          today: new Map(
            values
              .filter((v) => !isOwn(v) && countsIn(currency, v.currency))
              .map((v) => [v.vintageId, v.valueCents]),
          ),
          now,
        }),
      };
    },
  };
}

export type StatsService = ReturnType<typeof createStatsService>;
