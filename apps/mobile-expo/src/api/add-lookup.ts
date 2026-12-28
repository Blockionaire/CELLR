import { ADD_LOOKUP_LIMIT, type KnownAdd, type KnownAdds } from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";

/**
 * `POST /bottles/lookup`: which of these keys of `POST /bottles` already have their bottles in, each with what was
 * added (`result` null: those bottles were removed since, and the key is used up all the same). It adds and changes
 * nothing. A batch scan that is opened again asks it, so that a photo whose bottles went in right before the app was
 * closed is shown as added (scan/batch.ts). A key it does not name was never used, or its answer is not kept any more.
 */
export async function lookupAdds(
  api: ApiClient,
  keys: readonly string[],
  options?: RequestOptions,
): Promise<KnownAdd[]> {
  const known: KnownAdd[] = [];
  for (let from = 0; from < keys.length; from += ADD_LOOKUP_LIMIT) {
    const some = keys.slice(from, from + ADD_LOOKUP_LIMIT);
    known.push(...(await api.post<KnownAdds>("/bottles/lookup", { keys: some }, options)).adds);
  }
  return known;
}
