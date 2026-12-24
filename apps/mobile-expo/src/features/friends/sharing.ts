import { sameSharing, type ShareItem, type SharingView } from "@cellr/domain";
import type { QueryClient } from "@tanstack/react-query";
import type { ApiClient } from "../../api/client";
import { fetchSharing, saveSharing } from "../../api/friends";
import { sharingKey } from "../../api/keys";
import { editConflicts, withEdits, type ShareEdits } from "./model";

/**
 * SAVING WHAT I SHARE. `PUT /sharing` takes every setting at once, so a form that was filled a while ago would switch
 * sharing on again that was switched off elsewhere since. So a save reads what is set now first, puts only the
 * settings changed here over it, and sends nothing when one of those was changed elsewhere to something else: then the
 * person is asked (`asks`). The newest answer is in the cache either way, so the screen shows it.
 *
 * Between this read and the write lies one round trip in which another device could still save. The server has no
 * version of the settings to compare, so that moment remains.
 */
export async function saveShareEdits(
  api: ApiClient,
  client: QueryClient,
  userId: string,
  edits: ShareEdits,
): Promise<{ asks: ShareItem[] }> {
  const generation = api.generation();
  const store = async (view: SharingView) => {
    await client.cancelQueries({ queryKey: sharingKey(userId) }); // an older answer on its way must not land after
    if (api.generation() === generation) client.setQueryData(sharingKey(userId), view);
  };
  const now = await fetchSharing(api);
  await store(now);
  const asks = editConflicts(edits, now);
  if (asks.length > 0) return { asks };
  const next = withEdits(now, edits);
  // also when an earlier try, whose answer was lost, did it
  if (!sameSharing(next, now)) await store(await saveSharing(api, next, { generation }));
  return { asks };
}
