import { useQuery, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import type { ApiClient } from "../../api/client";
import { fetchContribution, putContribution, type ContributionView } from "../../api/contribution";
import { contributionKey } from "../../api/keys";
import { mayHaveHappened } from "../../api/write-runner";

/**
 * `GET /catalog-contribution`: whether my confirmed wines help CELLR's shared list. For Profile, where it is changed
 * (contribution-section.tsx), and for the note under the viewfinder (features/add/scanner-screen.tsx).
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
