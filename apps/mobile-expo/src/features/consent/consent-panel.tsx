import { View } from "react-native";
import { useLocale } from "use-intl";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { errorText, type Translate } from "../places/copy";
import { consentStatusText } from "./copy";
import type { ConsentControl } from "./hooks";

/**
 * THE WINE CONSENT, ASKED (WP3): the whole text of what is sent, to whom, why, and what happens without it (the
 * shared catalogue's `aiConsent.wine`), with "Allow" and "Not now" side by side, the same kind and the same size.
 * Shown in full whenever consent is not current (never asked, withdrawn, outdated), in the scanner and in Profile.
 *
 * - `scan`: in the scanner, over the photo just taken. After "Allow" the scan goes on with that photo
 *   (`onAllowed`); "Not now" ends the scan and leads to adding by hand (`onDecline`).
 * - `settings`: the consent screen (Profile, "Label reading"): the status, the text, and Withdraw while it is
 *   allowed. "Not now" goes back.
 */
export function ConsentPanel(props: {
  control: ConsentControl;
  mode: "scan" | "settings";
  t: Translate;
  onAllowed?: () => void;
  onDecline: () => void;
}) {
  const { control, mode, t } = props;
  const styles = useStyles();
  const locale = useLocale();
  const { consent, unsure } = control;
  const declineHint = t(mode === "scan" ? "mobile.consent.byHandHint" : "mobile.consent.backHint");
  const decline = (
    <Button
      accessibilityHint={declineHint}
      disabled={control.busy}
      kind="secondary"
      label={t("aiConsent.decline")}
      onPress={props.onDecline}
    />
  );

  /** Nothing can be chosen now (unreadable, or the server cannot record it yet): in the scanner, add by hand. */
  const instead =
    mode === "scan" ? (
      <Button
        accessibilityHint={declineHint}
        kind="secondary"
        label={t("mobile.add.byHand")}
        onPress={props.onDecline}
      />
    ) : (
      decline
    );

  if (!consent) {
    if (control.me.isError)
      return (
        <Card>
          <Text accessibilityLiveRegion="assertive" tone="danger">
            {errorText(t, control.me.error) ?? t("errors.INTERNAL")}
          </Text>
          <Button kind="secondary" label={t("scan.tryAgain")} onPress={control.reload} />
          {decline}
        </Card>
      );
    return <Loading label={t("mobile.consent.title")} shape="page" />;
  }

  const current = consent.kind === "known" && consent.view.current;
  const failure = control.error ? errorText(t, control.error) : null;
  const allow = async () => {
    if ((await control.allow()) && mode === "scan") props.onAllowed?.();
  };

  let actions;
  if (consent.kind === "unknown")
    // the server does not know consent yet: photos go as before WP3, and nothing can be chosen
    actions =
      mode === "scan" ? (
        <Button label={t("mobile.consent.readNow")} onPress={() => props.onAllowed?.()} />
      ) : null;
  else if (consent.kind === "unreadable")
    actions = (
      <>
        <Button kind="secondary" label={t("scan.tryAgain")} onPress={control.reload} />
        {instead}
      </>
    );
  else if (control.notYet) actions = instead;
  else if (unsure)
    actions = (
      <View style={styles.pair}>
        <Button
          needsConnection
          busy={control.busy}
          kind="secondary"
          label={t("aiConsent.withdraw")}
          onPress={() => void control.withdraw()}
        />
        <Button
          needsConnection
          disabled={control.busy || control.tooOld}
          kind="secondary"
          label={t("aiConsent.allow")}
          onPress={() => void allow()}
        />
      </View>
    );
  else if (current)
    actions = (
      <>
        {mode === "scan" ? (
          <Button label={t("mobile.consent.readNow")} onPress={() => props.onAllowed?.()} />
        ) : null}
        <Button
          needsConnection
          busy={control.busy}
          kind="secondary"
          label={t("aiConsent.withdraw")}
          onPress={() => void control.withdraw()}
        />
      </>
    );
  else if (control.tooOld) actions = decline;
  else
    actions = (
      <View style={styles.pair}>
        <Button
          needsConnection
          busy={control.busy}
          kind="secondary"
          label={t("aiConsent.allow")}
          onPress={() => void allow()}
        />
        {decline}
      </View>
    );

  return (
    <Card>
      <Text variant="title">{t("aiConsent.wine.title")}</Text>
      <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
        {consentStatusText(t, consent, unsure, locale)}
      </Text>
      {control.tooOld ? <Text>{t("mobile.consent.appTooOld")}</Text> : null}
      <Text>{t("aiConsent.wine.intro")}</Text>
      <View accessibilityRole="list" style={styles.list}>
        {(["sent1", "sent2", "sent3"] as const).map((key) => (
          <Text key={key}>{`•  ${t(`aiConsent.wine.${key}`)}`}</Text>
        ))}
      </View>
      <Text>{t("aiConsent.wine.outro")}</Text>
      {consent.kind === "unknown" ? (
        <Text tone="ink2" variant="small">
          {t("mobile.consent.notYet")}
        </Text>
      ) : null}
      {failure ? (
        <Text accessibilityLiveRegion="assertive" tone="danger">
          {failure}
        </Text>
      ) : null}
      {control.saved && !failure ? (
        <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
          {t("aiConsent.saved")}
        </Text>
      ) : null}
      {actions}
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  list: { gap: space.xs },
  pair: { gap: space.sm },
}));
