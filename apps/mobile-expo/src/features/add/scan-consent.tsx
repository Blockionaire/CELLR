import type { Runtime } from "../../runtime";
import { LoadingAs } from "../../ui/skeleton";
import { ConsentPanel } from "../consent/consent-panel";
import { useWineConsent } from "../consent/hooks";
import type { Translate } from "./copy";

/**
 * The consent prompt of a scan (features/consent): for the person the photo is for. Also a batch's. It stands under the
 * photo or among the batch, so it waits as a part of a page.
 */
export function ScanConsent(props: {
  runtime: Runtime;
  userId: string;
  t: Translate;
  onAllowed: () => void;
  onDecline: () => void;
}) {
  const control = useWineConsent(props.runtime, props.userId, props.t);
  return (
    <LoadingAs shape="lines">
      <ConsentPanel
        control={control}
        mode="scan"
        onAllowed={props.onAllowed}
        onDecline={props.onDecline}
        t={props.t}
      />
    </LoadingAs>
  );
}
