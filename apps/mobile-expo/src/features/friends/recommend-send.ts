import { mayHaveHappened } from "../../api/write-runner";
import type { ApiClient } from "../../api/client";
import { recommendWine } from "../../api/friends";

/**
 * SENDING A RECOMMENDATION TO SEVERAL FRIENDS, so that after a failure it is known who has it. The server sends one
 * request to friend after friend and answers an error when one of them fails, without saying who was served before
 * that. So the app asks for one friend at a time, in one submission:
 *
 * - `delivered`: the server said yes. They are not sent to again in this submission.
 * - `unsure`: no answer came. They may have it; sending again is the person's own choice, after a warning.
 * - the first failure stops it, and everyone after that was not sent to.
 *
 * Every request carries the submission's `key`. A server that knows it (packages/domain/src/friends.ts, `key`)
 * delivers one submission to a friend once, whatever is sent again; one that does not ignores it.
 */
export interface Submission {
  key: string;
  delivered: readonly string[];
  unsure: readonly string[];
}

export const newSubmission = (key: string): Submission => ({ key, delivered: [], unsure: [] });

/** Whether anyone has it or may have it: then closing the sheet does not forget it. */
export const underWay = (s: Submission): boolean => s.delivered.length + s.unsure.length > 0;

export async function sendToEach(
  api: ApiClient,
  submission: Submission,
  wine: { vintageId: string; note: string },
  friendIds: readonly string[],
  onChange: (next: Submission) => void,
): Promise<Submission> {
  // The whole round belongs to the session it was started in: signed out in between, the rest is not sent.
  const generation = api.generation();
  let now = submission;
  const set = (next: Submission) => {
    now = next;
    onChange(next);
  };
  const without = (ids: readonly string[], id: string) => ids.filter((x) => x !== id);
  for (const id of friendIds) {
    if (now.delivered.includes(id)) continue;
    try {
      await recommendWine(api, { ...wine, friendIds: [id], key: now.key }, { generation });
    } catch (error) {
      if (mayHaveHappened(error)) set({ ...now, unsure: [...without(now.unsure, id), id] });
      throw error;
    }
    set({ ...now, delivered: [...now.delivered, id], unsure: without(now.unsure, id) });
  }
  return now;
}
