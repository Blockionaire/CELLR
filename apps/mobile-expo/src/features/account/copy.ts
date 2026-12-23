import { knownMessage, type HouseholdSummary } from "@cellr/domain";
import { ApiError } from "../../api/client";
import { errorText, type Translate } from "../places/copy";
import type { DeletionState } from "./delete-account";

/**
 * THE PROFILE'S WORDS that are built from data (WP8). Plain TypeScript over a translator, so copy.test.ts checks
 * them in English and Dutch against the real catalogue. The web's words (`profile`, `errors`) wherever the web has
 * them; the app's own (`mobile.profile`) for what only the app says.
 */

/**
 * What the delete screen says under the button, for its state: the server's refusal in plain words (the 409 names
 * the households that block it, read from the members), that the answer was lost, or that the account is still
 * there. Null when there is nothing to say.
 */
export function deletionMessage(
  t: Translate,
  state: DeletionState,
  blocking: readonly HouseholdSummary[],
): string | null {
  switch (state.step) {
    case "refused": {
      const { error } = state;
      const onlyOwner =
        error instanceof ApiError &&
        error.code === "CONFLICT" &&
        knownMessage(error.serverMessage) === "onlyOwnerOf";
      if (onlyOwner && blocking.length > 0)
        return t("mobile.profile.deleteAccount.blockedBy", {
          households: blocking.map((h) => h.name).join(", "),
        });
      return errorText(t, error);
    }
    case "uncertain":
      return t("mobile.profile.deleteAccount.uncertain");
    case "stillThere":
      return t("mobile.profile.deleteAccount.stillThere");
    default:
      return null;
  }
}

/** The alert over the sign-in screen once the device is wiped: deleted, or signed out because the sign-in ended. */
export function deletionOutcome(
  t: Translate,
  state: DeletionState,
): { title: string; body: string } | null {
  if (state.step !== "deleted" && state.step !== "ended") return null;
  const incomplete = state.wipeIncomplete ? ` ${t("mobile.shell.signOutIncomplete.body")}` : "";
  return state.step === "deleted"
    ? {
        title: t("mobile.profile.deleteAccount.deletedTitle"),
        body: `${t("mobile.profile.deleteAccount.deletedBody")}${incomplete}`,
      }
    : {
        title: t("mobile.profile.deleteAccount.endedTitle"),
        body: `${t("mobile.profile.deleteAccount.endedBody")}${incomplete}`,
      };
}
