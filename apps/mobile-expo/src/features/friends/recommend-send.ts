import { mayHaveHappened } from "../../api/write-runner";
import { ApiError, type ApiClient } from "../../api/client";
import { recommendWine } from "../../api/friends";

/**
 * SENDING A RECOMMENDATION TO SEVERAL FRIENDS, so that after a failure it is known who has it. The server sends one
 * request to friend after friend and answers an error when one of them fails, without saying who was served before
 * that. So the app asks for one friend at a time, in one submission:
 *
 * - `delivered`: the server said yes. They are not sent to again in this submission.
 * - `unsure`: no answer came. They may have it; sending again is the person's own choice, after a warning.
 * - `dismissed`: no answer came, they stopped being a friend, and the person left it at that. Never sent to again in
 *   this submission, also not when they are a friend once more: they may have it.
 * - the first failure stops it, and everyone after that was not sent to.
 *
 * Every request carries the submission's `key`. A server that knows it (packages/domain/src/friends.ts, `key`)
 * delivers one submission to a friend once, whatever is sent again; one that does not ignores it.
 *
 * Every request also names the one household the wine was recommended from. When that is no longer the current one,
 * the rest is not sent: the wine belongs to that household's cellar.
 */
export interface Submission {
  key: string;
  delivered: readonly string[];
  unsure: readonly string[];
  dismissed: readonly string[];
}

export const newSubmission = (key: string): Submission => ({
  key,
  delivered: [],
  unsure: [],
  dismissed: [],
});

/** Whoever has it or may have it: none of them is offered to be ticked again. */
export const tried = (s: Submission): readonly string[] => [
  ...s.delivered,
  ...s.unsure,
  ...s.dismissed,
];

/** Whether anyone has it or may have it: then closing the sheet does not forget it. */
export const underWay = (s: Submission): boolean => tried(s).length > 0;

export async function sendToEach(
  api: ApiClient,
  submission: Submission,
  wine: {
    vintageId: string;
    note: string;
    /** The household whose page it was sent from, for the whole submission. */
    householdId: string;
    stillHere: () => boolean;
  },
  friendIds: readonly string[],
  onChange: (next: Submission) => void,
): Promise<Submission> {
  // The whole round belongs to the session it was started in: signed out in between, the rest is not sent.
  const generation = api.generation();
  const { vintageId, note, householdId, stillHere } = wine;
  /** Right before every send, also after a wait for a token: a definite no, in the server's own terms. */
  const beforeSend = () => {
    if (!stillHere()) throw new ApiError("HOUSEHOLD_CHANGED", "", false);
  };
  let now = submission;
  const set = (next: Submission) => {
    now = next;
    onChange(next);
  };
  const without = (ids: readonly string[], id: string) => ids.filter((x) => x !== id);
  for (const id of friendIds) {
    if (now.delivered.includes(id) || now.dismissed.includes(id)) continue;
    try {
      await recommendWine(
        api,
        { vintageId, note, friendIds: [id], key: now.key },
        { generation, household: householdId, beforeSend },
      );
    } catch (error) {
      if (mayHaveHappened(error)) set({ ...now, unsure: [...without(now.unsure, id), id] });
      throw error;
    }
    set({ ...now, delivered: [...now.delivered, id], unsure: without(now.unsure, id) });
  }
  return now;
}
