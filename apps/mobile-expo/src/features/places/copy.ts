import { ERROR_MESSAGES, knownMessage, type ErrorCode, type FridgeModel } from "@cellr/domain";
import { ApiError } from "../../api/client";
import { sizesInOrder, sizesToName, STANDARD_ML, type BottleSize } from "./fill-spot";
import { wineLine, type Cell, type FormProblem } from "./model";
import { differsFromFridge, narrowerRows, type PlaceDesign } from "./place-design";
import { sessionGone } from "./writes";

/**
 * THE PLACES' WORDS that are built from data (WP6): what VoiceOver reads for a spot, what a failure says. Plain
 * TypeScript over a translator, so copy.test.ts checks them in English and Dutch against the real catalogue.
 * The words are the web's (`placement`, `racks`, `newPlace`, `errors`) wherever the web has them, and the app's own
 * (`mobile.places`) for what only the app shows.
 */

/** A translator over the whole catalogue, as `useTranslations()` gives it (the keys are checked by the tests). */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

/** "Shelf 2, spot 5: free", "Shelf 2, spot 5: Producer · Wine 2019", or "…: this bottle, now". */
export function spotLabel(t: Translate, cell: Cell, currentBottleId?: string | null): string {
  const at = { row: cell.row, col: cell.col };
  if (!cell.bottle) return t("placement.spot.free", at);
  if (currentBottleId && cell.bottle.bottleId === currentBottleId)
    return t("placement.spot.current", at);
  return t("placement.spot.taken", { ...at, wine: wineLine(cell.bottle) });
}

/** A spot chosen for what is being placed: "Shelf 2, spot 5: your bottle goes here", or "…: bottle 2 of 3 goes here". */
export function chosenLabel(
  t: Translate,
  { row, col }: Pick<Cell, "row" | "col">,
  n: number,
  of: number,
): string {
  return of > 1
    ? t("mobile.places.picker.chosenOne", { row, col, n, count: of })
    : t("mobile.places.picker.chosen", { row, col });
}

/** "Rack · shelf 2 · spot 5", or "no place". */
export function whereLabel(
  t: Translate,
  where: { unit: string; row: number; col: number } | null,
): string {
  return where ? t("placement.where.spot", where) : t("placement.where.none");
}

/**
 * What the form says about a wine fridge of the list it was filled in from, a line each: what the maker states, how its
 * rows became shelves and which of them are narrower, what to check, and where it comes from. Once the layout was
 * changed, the lines about the shelves no longer hold, and it says that it was changed instead.
 */
export function fridgeNotes(
  t: Translate,
  model: FridgeModel,
  design: PlaceDesign,
  locale: string,
): string[] {
  const narrower = narrowerRows(model)
    .map((item) => t("mobile.places.fridge.narrowerItem", item))
    .join(", ");
  return [
    t("mobile.places.fridge.facts", { bottles: model.bottles, shelves: model.shelves }),
    ...(differsFromFridge(design, model)
      ? [t("mobile.places.fridge.changed")]
      : [
          t("mobile.places.fridge.rows"),
          ...(narrower ? [t("mobile.places.fridge.narrower", { list: narrower })] : []),
        ]),
    ...(model.check?.includes("shelves") ? [t("mobile.places.fridge.checkShelves")] : []),
    t("mobile.places.fridge.source", {
      date: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
        new Date(`${model.checkedOn}T00:00:00Z`),
      ),
    }),
  ];
}

/** A bottle's size, always named: "Size: 150 cl", or that it is not known. */
export const sizeName = (t: Translate, size: number | null): string =>
  size === null
    ? t("mobile.places.fill.sizeUnknown")
    : t("mobile.places.fill.size", { cl: size / 10 });

/** The same beside one bottle or row: an ordinary bottle's is not named. */
export const sizeText = (t: Translate, size: BottleSize): string | null =>
  size === STANDARD_ML
    ? null
    : size === "reading"
      ? t("mobile.places.fill.sizeReading")
      : sizeName(t, size);

/**
 * How big several bottles are that go together, in the order they go: "In this order: 2 of 75 cl, one of 150 cl." The
 * one size when they are alike; null when all are ordinary ones.
 */
export function sizesLine(
  t: Translate,
  bottles: readonly { id: string; formatMl?: number }[],
): string | null {
  const runs = sizesInOrder(sizesToName(bottles).values());
  const [first] = runs;
  if (!first) return null;
  if (runs.length === 1) return sizeName(t, first.size);
  const sizes = runs.map(({ size, count }) =>
    size === null
      ? t("mobile.places.moveMany.unknownSize", { count })
      : t("mobile.places.moveMany.ofSize", { count, cl: size / 10 }),
  );
  return t("mobile.places.moveMany.sizes", { sizes: sizes.join(", ") });
}

/**
 * A failed call in the person's words, as the web words it (`errorMessage` in apps/web/src/lib/api.ts): the
 * network sentence; a server sentence the web knows, translated (`errors.known.*`); any other sentence of the
 * server as it was written; else the code's own sentence. Null when the session ended or changed hands: the screen
 * is going away and says nothing, of this person or the next.
 */
export function errorText(t: Translate, error: unknown): string | null {
  if (sessionGone(error)) return null;
  if (!(error instanceof ApiError)) return t("errors.INTERNAL");
  if (error.code === "NETWORK") return t("errors.network");
  const known = knownMessage(error.serverMessage);
  if (known) return t(`errors.known.${known}`);
  const stock = ERROR_MESSAGES[error.code as ErrorCode] as string | undefined;
  if (error.serverMessage && error.serverMessage !== stock) return error.serverMessage;
  return t(`errors.${error.code}`);
}

/** A form check that failed on the phone, before anything was sent. */
export function problemText(t: Translate, problem: FormProblem): string {
  if (problem.kind === "known") return t(`errors.known.${problem.key}`);
  if (problem.kind === "nameTaken") return t("newPlace.nameTaken", { name: problem.name });
  return t("errors.VALIDATION");
}
