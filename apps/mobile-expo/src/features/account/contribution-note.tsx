import type { ApiClient } from "../../api/client";
import { Text } from "../../ui/text";
import { contributionNote, useContribution } from "./contribution";
import { useText } from "./hooks";

/**
 * The web's line that a wine added here may help CELLR's shared list: under the viewfinder, and at the last step of
 * adding by hand (contribution.ts decides which words, if any).
 */
export function ContributionNote({
  by,
  scope,
}: {
  by: "scan" | "hand";
  scope: { api: ApiClient; userId: string };
}) {
  const t = useText();
  const note = contributionNote(useContribution(scope), by);
  if (note === null) return null;
  return (
    <Text style={{ textAlign: "center" }} tone="ink3" variant="caption">
      {t(`profile.catalog.${note}`)}
    </Text>
  );
}
