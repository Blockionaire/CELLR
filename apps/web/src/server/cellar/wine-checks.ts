import "server-only";
import { checkFields, type WineType } from "@cellr/domain";
import { logInfo } from "@/server/log";

/** A wine as it is about to be saved: a new one, or one with an edit over it. */
export interface SavedFields {
  producer: string;
  name: string;
  type: WineType;
  countryCode?: string | null | undefined;
  region?: string | null | undefined;
  appellation?: string | null | undefined;
  grapes?: readonly string[] | undefined;
}

/**
 * The same questions as the forms ask (packages/domain, field-checks.ts), asked once more where a wine is saved: an older
 * app does not ask them, and a person may keep an answer that looks odd. They never refuse a save. One line says which
 * questions were left open (`kind: 1`), never the wine, so that a rule that asks too often is seen. Nothing is stored.
 */
export function noteOpenChecks(action: "create" | "edit", wine: SavedFields): void {
  const open = checkFields({
    producer: wine.producer,
    name: wine.name,
    type: wine.type,
    countryCode: wine.countryCode ?? "",
    region: wine.region ?? "",
    appellation: wine.appellation ?? "",
    grapes: (wine.grapes ?? []).join(", "),
  }).filter((check) => check.kind !== "place" || check.issue.kind === "differs");
  if (open.length === 0) return;
  logInfo("wine_saved_with_open_checks", {
    action,
    ...Object.fromEntries(open.map((check) => [check.kind, 1])),
  });
}
