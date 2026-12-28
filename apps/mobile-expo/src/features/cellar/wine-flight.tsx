import type { ReactElement } from "react";
import { useFlightFrom } from "../../ui/flight";
import type { PictureToken } from "./image-source";
import type { PictureWine } from "./picture";
import { BottlePortrait } from "./portrait";
import { STAGE_BOTTLE } from "./wine-scroll";

type StageWine = PictureWine & { producer: string; wineName: string };

/**
 * A card that opens a wine's page, with its picture flying to the page's stage (ui/flight.tsx): wrap the card's
 * picture in a view with `ref` and `style`, and call `launch` with that picture as the page is opened. The picture it
 * lands as is the stage's own bottle, drawn from the same wine.
 */
export function useWineFlight(
  wine: StageWine & { vintageId: string },
  base: string,
  accessToken: PictureToken | null,
) {
  const flight = useFlightFrom(wine.vintageId);
  return {
    ref: flight.ref,
    style: flight.style,
    launch(card: ReactElement) {
      flight.launch({ card, picture: stageBottle(wine, base, accessToken) });
    },
  };
}

/** The stage's bottle as the wine page draws it (wine-screen.tsx), without its turn. */
export function stageBottle(wine: StageWine, base: string, accessToken: PictureToken | null) {
  return (
    <BottlePortrait
      accessToken={accessToken}
      base={base}
      height={STAGE_BOTTLE.height}
      // the page shows a label photo when it names it; in the air it is hidden from VoiceOver (FlightLayer)
      printAlt={wine.image ? `${wine.producer} ${wine.wineName}` : undefined}
      wine={wine}
      width={STAGE_BOTTLE.width}
    />
  );
}
