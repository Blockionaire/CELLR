"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/ui/skeleton";

/**
 * THE CELLAR'S OWN WAY INTO SHARED RACKS, the second of the two files of shared racks that other screens import (the
 * first is `lazy.tsx`). Only lazy stubs: the chips, the rack's 3D screen, the sheets and the note in the list of
 * bottles without a place are downloaded when one of these is rendered, and the cellar renders them only where the
 * server said shared racks are open. Imported only by the cellar's own screens (the 3D cellar and the racks), never
 * by a screen that stands on many pages: what it reaches is large (the rack's 3D stage, the sheets) and so are its
 * sentences, which travel only with the pages that import it (i18n/client-messages.ts).
 */

/** Shared racks as chips in the cellar's row of places (and "Invitations" when someone asked me). */
export const SharedRackChips = dynamic(
  () => import("./cellar-entry").then((m) => m.SharedRackChips),
  {
    ssr: false,
  },
);

/** The row of places for a cellar with one place of its own: that place and the shared racks. */
export const SharedRackSingleRow = dynamic(
  () => import("./cellar-entry").then((m) => m.SharedRackSingleRow),
  { ssr: false },
);

/** For a cellar without a place of its own: the shared racks and the way in. */
export const SharedRacksAlone = dynamic(
  () => import("./cellar-entry").then((m) => m.SharedRacksAlone),
  { ssr: false },
);

/** The cellar's 3D screen while a shared rack is the place on screen. */
export const SharedRackScreen = dynamic(
  () => import("./cellar-entry").then((m) => m.SharedRackScreen),
  { ssr: false, loading: () => <Skeleton className="h-[26rem]" /> },
);

/** The calm way in under the cellar: my shared racks, invitations, a new rack. */
export const SharedRacksFooter = dynamic(
  () => import("./cellar-entry").then((m) => m.SharedRacksFooter),
  { ssr: false },
);

/** In my own cellar's list of bottles without a place: which of them stand in a shared rack. */
export const SharedRackUnplacedNote = dynamic(
  () => import("./unplaced-note").then((m) => m.SharedRackUnplacedNote),
  { ssr: false },
);
