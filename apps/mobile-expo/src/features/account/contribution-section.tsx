import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import type { ContributionView } from "../../api/contribution";
import { Button } from "../../ui/button";
import { Section } from "../../ui/section";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { errorText } from "../places/copy";
import { isUnread, saveContribution } from "./contribution";
import { useAccountWrite, useText, type AccountScope } from "./hooks";

/**
 * "HELP IMPROVE THE SHARED WINE LIST", as the web's Profile has it (its catalog-section.tsx) and in its words: what
 * counts, what is never shared, whether I am helping, and one button to change that. There only while CELLR collects
 * (`mode`), so not on a server without it. A choice that could not be read is said, never shown as a yes or a no.
 */
export function ContributionSection({
  scope,
  contribution,
}: {
  scope: AccountScope;
  contribution: UseQueryResult<ContributionView>;
}) {
  const t = useText();
  const write = useAccountWrite(scope);
  /** What was asked for last. The server's answer decides whether it came to that, also one read later. */
  const [asked, setAsked] = useState<boolean | null>(null);
  const view = contribution.data;

  if (view === undefined) {
    const why = contribution.error ? errorText(t, contribution.error) : null;
    // on its way, or the session ended; tried again, it stays (its reason is unknown until the answer)
    if (!isUnread(contribution) || (contribution.error && why === null)) return null;
    return (
      <Section title={t("profile.catalog.title")} variant="group">
        <Notice
          action={{
            label: t("common.retry"),
            onPress: () => void contribution.refetch(),
            busy: contribution.isFetching,
          }}
          message={t("mobile.profile.loadFailed")}
          note={why}
        />
      </Section>
    );
  }
  if (view.mode === "off") return null;

  const change = () => {
    const to = !view.active;
    setAsked(to);
    void write.run(() => saveContribution(scope.api, write.client, scope.userId, to));
  };
  const done = !write.busy && asked !== null && view.contribute === asked;
  // "That didn't work" only when that is certain: without an answer it may have.
  const unsure = write.uncertain;
  return (
    <Section title={t("profile.catalog.title")} variant="group">
      <Text tone="ink2">{t("profile.catalog.body")}</Text>
      <Text tone="ink2" variant="small">
        {t("profile.catalog.never")}
      </Text>
      <Text variant="small" weight="medium">
        {view.active ? t("profile.catalog.isOn") : t("profile.catalog.isOff")}
      </Text>
      <Button
        needsConnection
        busy={write.busy}
        kind="secondary"
        label={view.active ? t("profile.catalog.turnOff") : t("profile.catalog.turnOn")}
        onPress={change}
      />
      {done ? (
        <Notice
          message={view.active ? t("profile.catalog.switchedOn") : t("profile.catalog.switchedOff")}
          tone="ok"
        />
      ) : write.error ? (
        <Notice
          message={unsure ? errorText(t, write.error) : t("profile.catalog.failed")}
          note={unsure ? t("mobile.profile.sameAgain") : null}
        />
      ) : null}
    </Section>
  );
}
