import type { PinStatus } from "@cellr/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useTranslations } from "use-intl";
import { pinKey } from "../../api/keys";
import type { Runtime } from "../../runtime";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { space } from "../../ui/tokens";
import { fetchPinStatus, removePin, savePin } from "./api";
import { PinField } from "./pin-field";
import {
  apiErrorKey,
  chosenPinProblem,
  confirmedPinProblem,
  PIN_LENGTH,
  type ApiErrorKey,
  type PinProblem,
} from "./pin-choice";

type Step = { kind: "status" } | { kind: "choose" } | { kind: "confirm"; first: string };
type Notice = "pin.saved" | "pin.removed" | null;

/**
 * Profile › Sign-in and security (WP1): whether a PIN is set, setting or changing it (twice, the same, and not one
 * that is easy to guess) and switching it off, all through `/api/v1/me/pin` with the bearer token. The PIN typed here
 * stays in this screen's state until it is sent, and is cleared then, on cancel and when the screen goes.
 */
export function SecurityScreen({ runtime, userId }: { runtime: Runtime; userId: string }) {
  const t = useTranslations();
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: pinKey(userId),
    queryFn: ({ signal }) => fetchPinStatus(runtime.api, signal),
  });
  const [step, setStep] = useState<Step>({ kind: "status" });
  const [pin, setPin] = useState("");
  const [problem, setProblem] = useState<PinProblem | ApiErrorKey | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  // The PIN never outlives the screen.
  useEffect(() => () => setPin(""), []);

  const show = (next: PinStatus, said: Notice) => {
    queryClient.setQueryData(pinKey(userId), next);
    setNotice(said);
  };
  const reset = () => {
    setPin("");
    setProblem(null);
    setStep({ kind: "status" });
  };

  const choose = (value: string) => {
    const why = chosenPinProblem(value);
    setPin("");
    if (why) return setProblem(why);
    setProblem(null);
    setStep({ kind: "confirm", first: value });
  };

  const confirm = async (first: string, second: string) => {
    setPin("");
    const why = confirmedPinProblem(first, second);
    if (why) {
      setProblem(why);
      setStep({ kind: "choose" });
      return;
    }
    setBusy(true);
    try {
      show(await savePin(runtime.api, first), "pin.saved");
      reset();
    } catch (error) {
      setProblem(apiErrorKey(error));
      setStep({ kind: "choose" });
    } finally {
      setBusy(false);
    }
  };

  const switchOff = async () => {
    setBusy(true);
    setProblem(null);
    try {
      show(await removePin(runtime.api), "pin.removed");
    } catch (error) {
      setProblem(apiErrorKey(error));
    } finally {
      setBusy(false);
    }
  };

  if (status.isPending) return <Loading label={t("common.loading")} />;

  if (status.isError)
    return (
      <Screen edges={[]}>
        <Card>
          <Text>{t("mobile.security.pinScreen.loadFailed")}</Text>
          <Text tone="danger" variant="small">
            {t(apiErrorKey(status.error))}
          </Text>
          <Button
            kind="secondary"
            label={t("common.retry")}
            onPress={() => void status.refetch()}
          />
        </Card>
      </Screen>
    );

  const current = status.data;
  return (
    <Screen edges={[]}>
      <Card>
        <Text variant="headline">{t("pin.sectionTitle")}</Text>
        {!current.ready ? (
          <Text tone="ink2">{t("mobile.security.pinScreen.notReady")}</Text>
        ) : step.kind === "status" ? (
          <>
            <Text tone="ink2">{t(current.enabled ? "pin.sectionOn" : "pin.sectionOff")}</Text>
            {notice ? (
              <Text accessibilityLiveRegion="polite" tone="ok" variant="small">
                {t(notice)}
              </Text>
            ) : null}
            <View style={{ gap: space.sm }}>
              <Button
                disabled={busy}
                kind={current.enabled ? "secondary" : "primary"}
                label={t(current.enabled ? "pin.change" : "pin.offerYes")}
                onPress={() => {
                  setNotice(null);
                  setProblem(null);
                  setStep({ kind: "choose" });
                }}
              />
              {current.enabled ? (
                <Button
                  busy={busy}
                  kind="danger"
                  label={t("pin.turnOff")}
                  onPress={() => void switchOff()}
                />
              ) : null}
            </View>
          </>
        ) : (
          <>
            <Text>{t(step.kind === "choose" ? "pin.choose" : "pin.confirm")}</Text>
            <Text tone="ink2" variant="small">
              {t(step.kind === "choose" ? "pin.setBody" : "pin.confirmHint")}
            </Text>
            <PinField
              autoFocus
              editable={!busy}
              key={step.kind}
              label={t(step.kind === "choose" ? "pin.choose" : "pin.confirm")}
              onChange={(value) => {
                setPin(value);
                if (value.length > 0 && problem) setProblem(null);
              }}
              onComplete={(value) =>
                step.kind === "choose" ? choose(value) : void confirm(step.first, value)
              }
              value={pin}
            />
            <Button
              busy={busy}
              disabled={pin.length !== PIN_LENGTH}
              label={t(step.kind === "choose" ? "common.continue" : "common.save")}
              onPress={() => (step.kind === "choose" ? choose(pin) : void confirm(step.first, pin))}
            />
            <Button disabled={busy} kind="quiet" label={t("common.cancel")} onPress={reset} />
          </>
        )}
        {problem ? (
          <Text accessibilityLiveRegion="polite" tone="danger" variant="small">
            {t(problem)}
          </Text>
        ) : null}
      </Card>
      <Text tone="ink2" variant="small">
        {t("mobile.security.pinScreen.notStored")}
      </Text>
    </Screen>
  );
}
