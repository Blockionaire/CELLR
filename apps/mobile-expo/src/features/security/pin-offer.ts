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
 * - Someone who has a PIN needs no offer: that is remembered the same way, so the server is not asked at every launch.
 * - It never comes up over something the person is doing (an open sheet, the keyboard): then not in this launch, and
 *   nothing is remembered, so the next one tries again.
 */
export interface PinOffer {
  /** Whether it was made before. A file that cannot be read counts as yes. Never rejects. */
  made(): Promise<boolean>;
  /** Takes the one offer, made or not needed: true exactly once. Never rejects. */
  take(): Promise<boolean>;
  /** Not in this launch: nothing is written. */
  notNow(): void;
}

export function createPinOffer(marker: Pick<InstallMarker, "exists" | "write">): PinOffer {
  /** Settled for this launch: taken, or not now. */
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
    notNow() {
      taken = true;
    },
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
 * What to do with the offer for this person. `offer`: PINs work here and they have none. `needless`: they have one, or
 * one that was locked by wrong tries (its own words are on the security screen). `wait`: not known yet, offline, or
 * PINs do not work here.
 */
export function offerFor(
  status: Pick<PinStatus, "ready" | "enabled" | "locked"> | undefined,
): "offer" | "needless" | "wait" {
  if (!status?.ready) return "wait";
  return status.enabled || status.locked === true ? "needless" : "offer";
}
