"use client";

import dynamic from "next/dynamic";
import { lazy, Suspense, useSyncExternalStore, type ReactNode } from "react";
import { useSharedRacksOpen } from "./gate";

/**
 * ONE OF THE TWO FILES OF SHARED RACKS THAT OTHER SCREENS IMPORT (the other is `lazy-cellar.tsx`). It holds no logic
 * and no words: only where the real code is. That code (where a bottle of mine stands in a shared rack, the question
 * before it gets a place at home, the queries) is downloaded when one of these is rendered, and they are rendered
 * only where the server said shared racks are open (lib/shared-racks-gate.ts). With the gate closed nothing of it is
 * fetched and nothing is asked of the API.
 *
 * This file is imported by screens that stand on many pages (a wine card, a bottle's spot, the sheets of a wine), so
 * it reaches `in-shared-rack.tsx` only: whatever it reaches has its sentences handed to every page that shows such a
 * screen (i18n/client-messages.ts). The cellar's own way into shared racks (the chips, the rack's 3D screen, the
 * sheets) is in `lazy-cellar.tsx`, imported only by the cellar's own screens.
 *
 * Screens that live deep inside a page (a bottle's spot in a list, a sheet that moves bottles) do not get a prop for
 * the gate: the page sets `SharedRacksGate` from the server's decision, and the parts below that read it render
 * exactly what the screen rendered before while it is closed.
 */
export { SharedRacksGate, useSharedRacksOpen } from "./gate";

/** Next to a bottle listed "without a place": where it stands in a shared rack, if it does. */
export const SharedPlaceBadgeFor = dynamic(
  () => import("./in-shared-rack").then((m) => m.SharedPlaceBadgeFor),
  { ssr: false },
);

/** Before a bottle is given a place at home: asks first when it stands in a shared rack, else goes through. */
export const SharedPlaceAsk = dynamic(
  () => import("./in-shared-rack").then((m) => m.SharedPlaceAsk),
  { ssr: false },
);

/** The same question as a sheet of its own (for a screen without room for it, or one that asks from a sheet). */
export const SharedPlaceAskSheet = dynamic(
  () => import("./in-shared-rack").then((m) => m.SharedPlaceAskSheet),
  { ssr: false },
);

/** Under a count of bottles without a place: how many of them stand in a shared rack. */
export const SharedPlaceCount = dynamic(
  () => import("./in-shared-rack").then((m) => m.SharedPlaceCount),
  { ssr: false },
);

const PlaceLine = lazy(() =>
  import("./in-shared-rack").then((m) => ({ default: m.SharedPlaceLine })),
);
const noSubscription = () => () => {};

/**
 * Where a screen says "Not placed" for bottles of mine without a place: what is true instead, when shared racks are
 * open (the words of `in-shared-rack.tsx`: "In shared rack Cellar club · shelf 2, spot 3"). The screen's own words
 * (`children`) stay until the answer is in, and always when shared racks are closed: then nothing else is rendered,
 * fetched or downloaded.
 */
export function SharedPlaceOr({
  bottleIds,
  vintageId,
  children,
}: {
  /** The bottles the words are about. */
  bottleIds?: readonly string[] | undefined;
  /** Or: every bottle of this wine without a place in my own cellar. */
  vintageId?: string | undefined;
  children: ReactNode;
}) {
  const open = useSharedRacksOpen();
  // not on the server, as the stubs above: the first picture is the screen's own words
  const browser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  if (!open || !browser) return <>{children}</>;
  return (
    <Suspense fallback={children}>
      <PlaceLine bottleIds={bottleIds} vintageId={vintageId} fallback={children} />
    </Suspense>
  );
}

/** The same words as text, for a screen that can only show a string (an option of a select). Draws nothing. */
export const SharedPlaceTexts = dynamic(
  () => import("./in-shared-rack").then((m) => m.SharedPlaceTexts),
  { ssr: false },
);
