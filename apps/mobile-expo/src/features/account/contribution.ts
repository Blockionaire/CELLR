import { useQuery, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import type { ApiClient } from "../../api/client";
import { fetchContribution, putContribution, type ContributionView } from "../../api/contribution";
import { contributionKey } from "../../api/keys";
import { mayHaveHappened } from "../../api/write-runner";

/**
 * `GET /catalog-contribution`: whether my confirmed wines help CELLR's shared list. For Profile, where it is changed
 * (contribution-section.tsx), and for the note where wines are added (contribution-note.tsx).
 */
export const useContribution = (scope: {
  api: ApiClient;
  userId: string;
}): UseQueryResult<ContributionView> =>
  useQuery({
    queryKey: contributionKey(scope.userId),
    queryFn: ({ signal }) => fetchContribution(scope.api, { signal }),
  });

/**
 * The choice could not be read. Counted, not `isError`: that is reset while the read is tried again, and what is said
 * about it would be gone until the answer.
 */
export const isUnread = (
  status: Pick<UseQueryResult<ContributionView>, "data" | "errorUpdateCount">,
): boolean => status.data === undefined && status.errorUpdateCount > 0;

/**
 * Which of the web's lines (`profile.catalog.*`) an add shows: that the wine may help the shared list, while mine count;
 * that it could not be checked, when it could not; else none.
 */
export function contributionNote(
  status: Pick<UseQueryResult<ContributionView>, "data" | "errorUpdateCount">,
  by: "scan" | "hand",
): "scanNote" | "addNote" | "unknownNote" | null {
  if (isUnread(status)) return "unknownNote";
  if (!status.data?.active) return null;
  return by === "scan" ? "scanNote" : "addNote";
}

/**
 * SAVING THE CHOICE. What is shown afterwards is what the server says, never what was tapped. When the answer was lost
 * the choice is read again: if it is the one that was asked for, it was saved. Otherwise the failure is handed on, and
 * the screen shows what the server says now, or what it said before when that cannot be read either.
 */
export async function saveContribution(
  api: ApiClient,
  client: QueryClient,
  userId: string,
  contribute: boolean,
): Promise<ContributionView> {
  const generation = api.generation();
  const store = async (view: ContributionView) => {
    await client.cancelQueries({ queryKey: contributionKey(userId) }); // an older answer on its way must not land after
    if (api.generation() === generation) client.setQueryData(contributionKey(userId), view);
    return view;
  };
  try {
    return await store(await putContribution(api, contribute, { generation }));
  } catch (error) {
    if (!mayHaveHappened(error)) throw error;
    const now = await fetchContribution(api, { generation }).catch(() => null);
    if (now === null) throw error;
    await store(now);
    if (now.contribute !== contribute) throw error;
    return now;
  }
}
