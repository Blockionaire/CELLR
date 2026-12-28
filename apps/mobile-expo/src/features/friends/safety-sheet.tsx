import type { ContentReport, PersonCard } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../ui/button";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useText } from "../account/hooks";
import { reportKey, safetyErrorText } from "../report/report";
import { ReportForm, useReported } from "../report/report-form";
import { AFTER_BLOCK, blockAndEvict, refreshFriends } from "./cache";
import { nameOf } from "./copy";
import { useBlocks, useFriendWrite, type FriendScope } from "./hooks";

/** What "Report or block" was tapped beside: a person (a friend, someone found, a request), or what they wrote. */
export interface SafetyAbout extends Pick<ContentReport, "kind" | "id"> {
  person: PersonCard;
}

/** "Report or block", beside a person or something they wrote. The screen holds the sheet (`SafetySheet`). */
export function SafetyButton({
  about,
  hint,
  onOpen,
}: {
  about: SafetyAbout;
  /** What it stands beside, for VoiceOver, when that is more than the person. */
  hint?: string;
  onOpen: (about: SafetyAbout) => void;
}) {
  const t = useText();
  return (
    <Button
      needsConnection
      accessibilityHint={hint ?? nameOf(t, about.person)}
      kind="quiet"
      label={t("safety.open")}
      onPress={() => onOpen(about)}
    />
  );
}

/**
 * REPORT OR BLOCK (App Store guideline 1.2), as the web's sheet (apps/web/src/features/friends/safety.tsx): two
 * separate things to do. Report sends a reason (features/report). Block says beforehand what goes; it stays on offer
 * after a report was sent. On a server without migration 0086 the sheet says that neither is available yet.
 */
export function SafetySheet({
  scope,
  about,
  onClose,
  onBlocked,
}: {
  scope: FriendScope;
  /** Null closes the sheet. */
  about: SafetyAbout | null;
  onClose: () => void;
  /** The server has the block, told before anything is read again: this screen may be about someone who is gone. */
  onBlocked?: () => void;
}) {
  if (!about) return null;
  return (
    <Safety
      about={about}
      key={reportKey(about)}
      onClose={onClose}
      scope={scope}
      {...(onBlocked ? { onBlocked } : {})}
    />
  );
}

function Safety({
  scope,
  about,
  onClose,
  onBlocked,
}: {
  scope: FriendScope;
  about: SafetyAbout;
  onClose: () => void;
  onBlocked?: () => void;
}) {
  const t = useText();
  const styles = useStyles();
  const client = useQueryClient();
  const notReady = useBlocks(scope).data?.ready === false;
  const reported = useReported(scope.userId).includes(reportKey(about));
  const [reporting, setReporting] = useState(false);
  // The block itself cleared what was held of them; the lists are read again without keeping the sheet waiting.
  const block = useFriendWrite<{ ok: true }>(async () => {
    void refreshFriends(client, scope.userId, AFTER_BLOCK).catch(() => undefined);
  });
  const { person } = about;
  const name = nameOf(t, person);
  const sending = reporting || block.busy;
  const blocked = block.state.status === "done";
  const failed = block.state.status === "failed" ? block.state : null;
  // What they wrote may be gone with the block; the person can still be reported.
  const canReport = !blocked || about.kind === "person" || reported;

  const onBlock = () =>
    void block.run(person.userId, async () => {
      const done = await blockAndEvict(scope.api, client, scope.userId, person);
      onBlocked?.();
      return done;
    });

  return (
    <Sheet
      locked={sending}
      onClose={onClose}
      open
      title={t("safety.title", { name })}
      {...(blocked || notReady
        ? { footer: <Button disabled={sending} label={t("feedback.done")} onPress={onClose} /> }
        : {})}
    >
      {notReady ? (
        <Notice message={t("mobile.report.notReady")} tone="info" />
      ) : (
        <>
          {canReport ? (
            <View style={styles.part}>
              <Text accessibilityRole="header" variant="title">
                {t("safety.reportTitle")}
              </Text>
              <ReportForm
                api={scope.api}
                body={t(`safety.reportBody.${about.kind}`)}
                disabled={block.busy}
                onBusy={setReporting}
                subject={{ kind: about.kind, id: about.id }}
                userId={scope.userId}
              />
            </View>
          ) : null}
          <View style={[styles.part, canReport ? styles.second : null]}>
            <Text accessibilityRole="header" variant="title">
              {t("safety.blockTitle", { name })}
            </Text>
            {blocked ? (
              <Notice
                message={t("safety.blocked")}
                note={t("mobile.report.blockedNote")}
                tone="ok"
              />
            ) : (
              <>
                <Text tone="ink2">{t("safety.blockBody")}</Text>
                {failed ? (
                  <Notice
                    message={safetyErrorText(t, failed.error)}
                    note={failed.uncertain ? t("mobile.friends.safeAgain") : null}
                  />
                ) : null}
                <Button
                  needsConnection
                  accessibilityHint={name}
                  busy={block.busy}
                  disabled={reporting}
                  kind="danger"
                  label={t("safety.block")}
                  onPress={onBlock}
                />
              </>
            )}
          </View>
        </>
      )}
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  part: { gap: space.lg },
  second: { paddingTop: space.xl, borderTopWidth: 1, borderTopColor: colors.hairline },
}));
