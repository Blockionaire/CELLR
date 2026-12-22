import type { StorageKind, WineType } from "@cellr/domain";
import type { SFSymbol } from "expo-symbols";
import { wineTints } from "../../ui/tokens";

/** Each kind of place as an SF Symbol: the web draws a small line drawing of each (`KindGlyph`), iOS has its own. */
export const KIND_SYMBOL: Readonly<Record<StorageKind, SFSymbol>> = {
  fridge: "refrigerator",
  rack: "square.grid.3x3",
  cabinet: "cabinet",
  shelving: "books.vertical",
  wall: "rhombus",
  other: "square.grid.2x2",
};

/** A taken spot in its wine's colour, as the web's slot preview draws it (`--wine-<type>`). */
export const WINE_TINT: Readonly<Record<WineType, string>> = {
  red: wineTints.wineRed,
  white: wineTints.wineWhite,
  rose: wineTints.wineRose,
  sparkling: wineTints.wineSparkling,
  orange: wineTints.wineOrange,
  dessert: wineTints.wineDessert,
  fortified: wineTints.wineFortified,
};
