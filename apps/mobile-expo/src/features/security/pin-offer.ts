import type { PinStatus } from "@cellr/domain";
import type { InstallMarker } from "../../auth/install-marker";

/**
 * "SIGN IN FASTER NEXT TIME?": the offer to set a PIN, after signing in, as the web makes it in its sign-in form
 * (sign-in-form.tsx, "offer"). Once per install of the app, whoever signs in:
 *
 * - What is kept is an empty file that says "offered" (device/install-marker-file.ts), and nothing of whom: so it can
 *   stay when someone signs out, and it goes with the app. A second person on the same phone is not asked; the PIN is
 *   under Profile > Sign-in and security for everyone.
 * - It is written before the offer shows, and an offer that cannot be remembered is not made: closing the app, a swipe
 *   or a full disk never brings it back.
 */
export interface PinOffer {
  /** Whether it was made before. A file that cannot be read counts as yes. Never rejects. */
  made(): Promise<boolean>;
  /** Takes the one offer: true exactly once. Never rejects. */
  take(): Promise<boolean>;
}

export function createPinOffer(marker: Pick<InstallMarker, "exists" | "write">): PinOffer {
  let taken = false;
  const made = async () => {
    if (taken) return true;
    try {
      return await marker.exists();
    } catch {
      return true;
    }
  };
  return {
    made,
    async take() {
      if (await made()) return false;
      if (taken) return false; // another call took it while this one was looking
      taken = true;
      try {
        await marker.write();
        return true;
      } catch {
        return false;
      }
    },
  };
}

/**
 * Whether there is something to offer: PINs work here and this person has none. One that was locked by wrong tries is
 * no first PIN: its own words are on the security screen. Not known yet (or offline): not now.
 */
export const offersPin = (
  status: Pick<PinStatus, "ready" | "enabled" | "locked"> | undefined,
): boolean => status !== undefined && status.ready && !status.enabled && status.locked !== true;
