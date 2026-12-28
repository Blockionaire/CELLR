import { useEffect, useSyncExternalStore } from "react";
import { cover } from "../../ui/covers";
import { endMoment, leaveMoment, onMoment, playingNow, type Playing } from "./moment-store";
import { OpenMoment } from "./open-moment";

/**
 * WHERE THE MOMENTS PLAY: over every page, as the flying picture does (ui/flight.tsx), never in a sheet: a sheet is a
 * modal, and two modals cannot lie over each other. Which one plays, and the page's `onLeave`: moment-store.ts.
 *
 * While one plays it covers the page (ui/covers.ts): the page's message pill waits behind it, as it waits behind a
 * sheet, and comes when the moment is gone.
 */
export function MomentLayer() {
  const now = useSyncExternalStore(onMoment, playingNow);
  if (!now) return null;
  return <Moment key={now.id} playing={now} />;
}

function Moment({ playing: { id, spec, kind } }: { playing: Playing }) {
  // released a beat after the moment is gone, so that a tasting sheet that opened as it left has covered the page by
  // then, and the pill never shows in between
  useEffect(() => {
    const release = cover();
    return () => {
      setTimeout(release, 120);
    };
  }, []);
  return (
    <OpenMoment
      kind={kind}
      onGone={() => endMoment(id)}
      onLeave={(rating) => leaveMoment(id, rating)}
      spec={spec}
    />
  );
}
