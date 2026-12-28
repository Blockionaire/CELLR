import type { SFSymbol } from "expo-symbols";
import { MIN_TOUCH, space } from "../../ui/tokens";

/**
 * THE WAYS TO ADD WINE that the Cellar's plus offers (add-wines.tsx): exactly the pages the app has for it, in the words
 * and with the symbols those pages and the ways to them have elsewhere. Plain TypeScript, so its test runs in Node.
 */
export interface AddWay {
  to: "/scan" | "/add" | "/scan-batch" | "/import";
  icon: SFSymbol;
  /** Keys of the whole catalogue. */
  title: string;
  body: string;
}

export const ADD_WAYS: readonly AddWay[] = [
  {
    to: "/scan",
    icon: "camera.viewfinder",
    title: "scan.title",
    body: "scan.modes.singleHint",
  },
  { to: "/add", icon: "pencil", title: "mobile.add.byHand", body: "mobile.add.byHandHint" },
  {
    to: "/scan-batch",
    icon: "square.stack",
    title: "mobile.batch.title",
    body: "scan.modes.batchHint",
  },
  {
    to: "/import",
    icon: "square.and.arrow.down",
    title: "profile.importLink",
    body: "profile.importBody",
  },
];

/** How far the plus stands from the top of the page: the search bar's own padding, so the two line up. */
export const ADD_TOP = space.sm;

/** What a line beside the plus leaves free for it at its end. */
export const ADD_ROOM = MIN_TOUCH + space.sm;

/** From where the page is scrolled this far, the search comes beside the plus. `rest`: where the search sticks. */
export const besideFrom = (rest: number): number => Math.max(0, rest - ADD_ROOM);
