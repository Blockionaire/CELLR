import {
  OtpCodeSchema,
  SIGN_IN_CODE_EXAMPLE,
  SIGN_IN_CODE_FIELD_LENGTH,
  type PinStatus,
} from "@cellr/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { TextInput, View } from "react-native";
import { useTranslations } from "use-intl";
import { ApiError } from "../../api/client";
import { fetchMe } from "../../api/cellar";
import { meKey, pinKey } from "../../api/keys";
import { SignInError } from "../../auth/auth-errors";
import { createRobotCheck, RobotCheckStopped } from "../../auth/robot-check";
import type { Runtime } from "../../runtime";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { signInMessage, type SignInMessageKey } from "../../ui/copy";
import { PrivacyCover } from "../../ui/privacy-cover";
import { RobotCheckView } from "../../ui/robot-check-view";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useAppActive } from "../../ui/use-app-active";
import { confirmStepUpCode, fetchPinStatus, removePin, savePin, sendStepUpCode } from "./api";
import {
  afterLostChange,
  apiErrorKey,
  changeMayHaveBeenSaved,
  chosenPinProblem,
  confirmedPinProblem,
  pinRefused,
  pinStatusKeys,
  type ApiErrorKey,
  type PinProblem,
} from "./pin-choice";
import { PinPad } from "./pin-pad";

/**
 * Where the screen is. The first PIN lives in `confirm` only, and nowhere once it is sent (`saving` holds none).
 * `code`: an e-mailed code first, when the server asks for one (contract §3.1.2).
 */
type Step =
  | { kind: "status" }
  | { kind: "code"; sent: boolean }
  | { kind: "choose" }
  | { kind: "confirm"; first: string }
  | { kind: "saving" };
type Notice = "pin.saved" | "pin.removed" | null;
type Problem = PinProblem | ApiErrorKey | SignInMessageKey | "errors.known.otpCode";

/**
 * Profile › Sign-in and security (WP1): whether a PIN is set, setting or changing it (twice, the same, and not one
 * that is easy to guess) and switching it off, through `/api/v1/me/pin` with the bearer token. Setting or changing it
 * needs an e-mail code that the server itself verified for this session, once per change (contract §3.1.2). This app
 * verifies its sign-in code with Supabase Auth directly, so the server never saw it: before the first PIN, and before
 * every later change, `confirmed` is false (or the server answers REAUTH_REQUIRED) and a code is e-mailed and typed
 * here first. After a change whose answer was lost the code that allowed it is used up: the screen says at once, and
 * again in the code step, that the change may not have been saved and a new code is needed, reads the status again,
 * and takes no other PIN until it has (`afterLostChange`). Switching it off needs no code. A PIN locked after
 * five wrong tries (`locked`) is shown as such, and setting a new one (with a code) replaces it.
 *
 * The PIN is typed on the app's own keypad (pin-pad.tsx) and kept in this screen's state only while it is being
 * chosen: it is cleared when it is sent, when the screen loses focus (another tab, going back), and when the app
 * leaves the foreground, and the screen is covered while the app is not in the foreground (app switcher).
 */
export function SecurityScreen({ runtime, userId }: { runtime: Runtime; userId: string }) {
  const t = useTranslations();
  const { colors, shared } = useTheme();
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: pinKey(userId),
    queryFn: ({ signal }) => fetchPinStatus(runtime.api, signal),
  });
  const me = useQuery({
    queryKey: meKey(userId),
    queryFn: ({ signal }) => fetchMe(runtime.api, signal),
  });
  const robot = useMemo(
    () => createRobotCheck({ baseUrl: runtime.config.apiBaseUrl }),
    [runtime.config.apiBaseUrl],
  );
  const [step, setStep] = useState<Step>({ kind: "status" });
  const [pin, setPin] = useState("");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  /** When a PIN change's answer was lost: it may have been saved, and its code is used up either way. */
  const [lostAt, setLostAt] = useState<number | null>(null);
  // Leaving the app forgets the PIN. A code step stays: the code is read in Mail, outside the app.
  const active = useAppActive(() => {
    setPin("");
    setStep((current) =>
      current.kind === "choose" || current.kind === "confirm" ? { kind: "choose" } : current,
    );
  });

  /** Every PIN typed here, gone; back to the status. */
  const reset = useCallback(() => {
    robot.stop(); // also when the server is still being asked: no code goes out for a screen that was left
    setPin("");
    setCode("");
    setProblem(null);
    setStep({ kind: "status" });
  }, [robot]);

  // Leaving the screen (another tab, back) forgets everything typed; the screen is not unmounted by a tab switch.
  useFocusEffect(useCallback(() => reset, [reset]));

  const show = (next: PinStatus, said: Notice) => {
    queryClient.setQueryData(pinKey(userId), next);
    setNotice(said);
  };

  const needsCode = (error: unknown) =>
    error instanceof ApiError && error.code === "REAUTH_REQUIRED";

  const choose = (value: string) => {
    setPin("");
    const why = chosenPinProblem(value);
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
    setStep({ kind: "saving" }); // the first PIN is in no state from here on
    setBusy(true);
    try {
      show(await savePin(runtime.api, first), "pin.saved");
      setLostAt(null);
      reset();
    } catch (error) {
      if (needsCode(error)) {
        setProblem(null);
        setStep({ kind: "code", sent: false });
      } else if (changeMayHaveBeenSaved(error)) {
        // Said at once (the status step shows why), and the status read again before another PIN is taken.
        setLostAt(Date.now());
        setProblem(null);
        setStep({ kind: "status" });
        void status.refetch();
      } else {
        setProblem(apiErrorKey(error));
        setStep({ kind: "choose" });
      }
    } finally {
      setBusy(false);
    }
  };

  const sendCode = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await sendStepUpCode(runtime.api, await robot.token());
      setCode("");
      setStep({ kind: "code", sent: true });
    } catch (error) {
      if (!(error instanceof RobotCheckStopped))
        setProblem(error instanceof SignInError ? signInMessage(error) : apiErrorKey(error));
    } finally {
      setBusy(false);
    }
  };

  const confirmCode = async () => {
    const parsed = OtpCodeSchema.safeParse(code);
    if (!parsed.success) return setProblem("errors.known.otpCode");
    setBusy(true);
    setProblem(null);
    try {
      queryClient.setQueryData(pinKey(userId), await confirmStepUpCode(runtime.api, parsed.data));
      setCode("");
      setStep({ kind: "choose" });
    } catch (error) {
      setCode("");
      setProblem(apiErrorKey(error));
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

  if (status.isPending) return <Loading inset label={t("common.loading")} shape="cards" />;

  if (status.isError)
    return (
      <Screen edges={[]}>
        <Card>
          {/* Offline since the change: the read after it failed too, and it may still have been saved. */}
          {lostAt !== null ? (
            <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
              {t("mobile.security.pinScreen.lostChange")}
            </Text>
          ) : null}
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
  const lost = afterLostChange(current, status.dataUpdatedAt, lostAt);
  const lostNotice = lost.warn ? (
    <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
      {t("mobile.security.pinScreen.lostChange")}
    </Text>
  ) : null;
  const email = me.data?.email ?? "";
  const choosing = step.kind === "choose" || step.kind === "confirm" || step.kind === "saving";
  return (
    <View style={{ flex: 1 }}>
      <Screen edges={[]}>
        <Card>
          <Text variant="headline">{t("pin.sectionTitle")}</Text>
          {!current.ready ? (
            <Text tone="ink2">{t("mobile.security.pinScreen.notReady")}</Text>
          ) : step.kind === "status" ? (
            <>
              <Text tone="ink2">{t(pinStatusKeys(current).text)}</Text>
              {lostNotice}
              {notice ? (
                <Text accessibilityLiveRegion="polite" tone="ok" variant="small">
                  {t(notice)}
                </Text>
              ) : null}
              <View style={{ gap: space.sm }}>
                <Button
                  needsConnection
                  disabled={busy}
                  kind={current.enabled ? "secondary" : "primary"}
                  label={t(pinStatusKeys(current).action)}
                  onPress={() => {
                    setNotice(null);
                    setProblem(null);
                    setStep(
                      lost.next === "code" ? { kind: "code", sent: false } : { kind: "choose" },
                    );
                  }}
                />
                {current.enabled ? (
                  <Button
                    needsConnection
                    busy={busy}
                    kind="danger"
                    label={t("pin.turnOff")}
                    onPress={() => void switchOff()}
                  />
                ) : null}
              </View>
            </>
          ) : step.kind === "code" ? (
            <>
              <Text>{t("pin.stepUpTitle")}</Text>
              {lostNotice}
              {!step.sent ? (
                <>
                  <Text tone="ink2" variant="small">
                    {t("pin.stepUpBody", { email })}
                  </Text>
                  <Button
                    needsConnection
                    busy={busy}
                    label={t("pin.stepUpSend")}
                    onPress={() => void sendCode()}
                  />
                </>
              ) : (
                <>
                  <Text tone="ink2" variant="small">
                    {t("pin.stepUpSent", { email })}
                  </Text>
                  <TextInput
                    accessibilityLabel={t("pin.stepUpCode")}
                    autoComplete="one-time-code"
                    autoFocus
                    editable={!busy}
                    inputMode="numeric"
                    maxLength={SIGN_IN_CODE_FIELD_LENGTH}
                    onChangeText={(value) => {
                      setCode(value);
                      if (problem) setProblem(null);
                    }}
                    onSubmitEditing={() => void confirmCode()}
                    placeholder={SIGN_IN_CODE_EXAMPLE}
                    placeholderTextColor={colors.ink3}
                    returnKeyType="done"
                    style={shared.input}
                    textContentType="oneTimeCode"
                    value={code}
                  />
                  <Button
                    needsConnection
                    busy={busy}
                    label={t("pin.stepUpConfirm")}
                    onPress={() => void confirmCode()}
                  />
                  <Button
                    needsConnection
                    disabled={busy}
                    kind="quiet"
                    label={t("pin.stepUpResend")}
                    onPress={() => void sendCode()}
                  />
                </>
              )}
              <RobotCheckView baseUrl={runtime.config.apiBaseUrl} check={robot} />
              <Button disabled={busy} kind="quiet" label={t("common.cancel")} onPress={reset} />
            </>
          ) : choosing ? (
            <>
              <Text>{t(step.kind === "choose" ? "pin.choose" : "pin.confirm")}</Text>
              <Text tone="ink2" variant="small">
                {t(step.kind === "choose" ? "pin.setBody" : "pin.confirmHint")}
              </Text>
              <PinPad
                disabled={busy || step.kind === "saving"}
                key={step.kind}
                label={t(step.kind === "choose" ? "pin.choose" : "pin.confirm")}
                onChange={(value) => {
                  setPin(value);
                  if (value.length > 0 && problem) setProblem(null);
                }}
                onComplete={(value) =>
                  step.kind === "choose"
                    ? choose(value)
                    : step.kind === "confirm"
                      ? void confirm(step.first, value)
                      : undefined
                }
                refused={pinRefused(problem)}
                value={pin}
              />
              <Button disabled={busy} kind="quiet" label={t("common.cancel")} onPress={reset} />
            </>
          ) : null}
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
      <PrivacyCover shown={!active} />
    </View>
  );
}
