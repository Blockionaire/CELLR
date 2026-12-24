import {
  EmailSchema,
  OtpCodeSchema,
  SIGN_IN_CODE_EXAMPLE,
  SIGN_IN_CODE_FIELD_LENGTH,
} from "@cellr/domain";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { createPinSignIn } from "../auth/pin-sign-in";
import { createResendWait, requestCode } from "../auth/resend";
import { createRobotCheck, RobotCheckStopped } from "../auth/robot-check";
import {
  adoptFor,
  createSignInAttempts,
  runAttempt,
  type SignInAttempt,
} from "../auth/sign-in-attempts";
import { APP_NAME } from "../config/app-name";
import { PIN_LENGTH, pinRefused } from "../features/security/pin-choice";
import { PinPad } from "../features/security/pin-pad";
import { getRuntime, type Runtime } from "../runtime";
import { Button } from "../ui/button";
import { usePageLight } from "../ui/page-light";
import { PrivacyCover } from "../ui/privacy-cover";
import { RobotCheckView } from "../ui/robot-check-view";
import { useAnnounce } from "../ui/announce";
import { signInMessage, type SignInMessageKey } from "../ui/copy";
import { Text } from "../ui/text";
import { makeStyles, useTheme } from "../ui/theme";
import { space, spacing } from "../ui/tokens";
import { useAppActive } from "../ui/use-app-active";
import { useSession, useWipeIncomplete } from "../ui/use-session";

/**
 * Sign-in, in Dutch or English, with the e-mailed code straight against Supabase Auth
 * (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.1), or with the PIN through `POST /api/v1/auth/pin` and its native branch
 * (§3.1.1). The address, the code and the PIN are checked with the web's own schemas first. Either way the session
 * that comes back goes to the session manager's `adopt`, which writes it to the Keychain before the app uses it; the
 * guard in the root layout then opens the app.
 *
 * A code that does not come can be sent again, after the web's own wait (auth/resend.ts); Supabase Auth's limits decide
 * whether it is, and what is said is the same for every address.
 *
 * When the server says so, a robot check comes before every code (auth/robot-check.ts); it belongs to the attempt that
 * asks for the code, and ends with it.
 *
 * Every step is one attempt (auth/sign-in-attempts.ts): another address, a newer step, the screen going away or the
 * session changing hands meanwhile overtakes it, and an overtaken answer is never adopted nor shown. The PIN is typed
 * on the app's own keypad and kept in this screen's state only until it is sent; it is cleared when the app leaves the
 * foreground, and the screen is covered while it is not in the foreground.
 */
export default function SignInScreen() {
  const result = getRuntime();
  if (!result.ok) return <ConfigProblem problems={result.problems} />;
  return <SignIn runtime={result.runtime} />;
}

/** A build without (valid) configuration says which variables are wrong, by name, and does nothing else. */
function ConfigProblem({ problems }: { problems: readonly string[] }) {
  const styles = useStyles();
  const light = usePageLight();
  const t = useTranslations("mobile.security.config");
  return (
    <SafeAreaView style={[styles.screen, light]}>
      <ScrollView contentContainerStyle={styles.form}>
        <Text variant="headline">{t("title")}</Text>
        <Text tone="ink2">{t("body")}</Text>
        {problems.map((problem) => (
          <Text key={problem} tone="danger" variant="small">
            {problem}
          </Text>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

type Step = "email" | "code" | "pin";

function SignIn({ runtime }: { runtime: Runtime }) {
  const styles = useStyles();
  const light = usePageLight();
  const { colors, shared } = useTheme();
  const t = useTranslations();
  const { status } = useSession(runtime.session);
  const pinSignIn = useMemo(
    () => createPinSignIn({ baseUrl: runtime.config.apiBaseUrl }),
    [runtime.config.apiBaseUrl],
  );
  const attempts = useMemo(() => createSignInAttempts(runtime.session), [runtime.session]);
  useEffect(() => () => attempts.cancel(), [attempts]); // the screen gone: nothing it started is adopted
  const robot = useMemo(
    () => createRobotCheck({ baseUrl: runtime.config.apiBaseUrl }),
    [runtime.config.apiBaseUrl],
  );
  const [wait] = useState(() => createResendWait());
  const secondsLeft = useSyncExternalStore(wait.subscribe, wait.left);
  const [resent, setResent] = useState(false);
  useAnnounce(resent ? t("signIn.resent") : null);
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const active = useAppActive(() => setPin("")); // leaving the app forgets a PIN being typed
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<
    | SignInMessageKey
    | "signIn.invalidEmail"
    | "errors.known.otpCode"
    | "errors.known.sixDigits"
    | null
  >(null);

  if (status === "restoring")
    return (
      <View style={[shared.screen, shared.centered]}>
        <ActivityIndicator color={colors.accentFg} />
      </View>
    );

  /** One attempt: what it shows (an error, busy) is only shown while it is still this screen's latest. */
  const run = (work: (attempt: SignInAttempt) => Promise<void>) => {
    setError(null);
    setResent(false);
    return runAttempt(attempts, work, {
      busy: setBusy,
      failed: (failure) => {
        if (!(failure instanceof RobotCheckStopped)) setError(signInMessage(failure));
      },
    });
  };

  /** The address, checked as the web checks it; null (and the reason shown) when it is not one. */
  const checkedEmail = (): string | null => {
    const parsed = EmailSchema.safeParse(email);
    if (!parsed.success) {
      setError("signIn.invalidEmail");
      return null;
    }
    setEmail(parsed.data);
    return parsed.data;
  };

  /** Asks for a code, after a robot check of its own if there is one. */
  const ask = (attempt: SignInAttempt, address: string) =>
    requestCode(attempt, wait, async () =>
      runtime.auth.sendCode(address, await robot.token(attempt.signal)),
    );

  const sendCode = () => {
    const address = checkedEmail();
    if (!address) return;
    setPin("");
    void run(async (attempt) => {
      const sent = await ask(attempt, address);
      if (!sent) return; // overtaken: this screen has moved on
      setCode("");
      setStep("code");
    });
  };

  /** Another code for the same address: the one before may no longer work, so what was typed of it goes. */
  const resend = () => {
    const address = email;
    void run(async (attempt) => {
      const sent = await ask(attempt, address);
      if (!sent) return;
      setCode("");
      setResent(true);
    });
  };

  const verify = () => {
    const parsed = OtpCodeSchema.safeParse(code);
    if (!parsed.success) return setError("errors.known.otpCode");
    const address = email;
    void run(async (attempt) => {
      // the Keychain first; the guard in the layout then shows the app. Never for an overtaken attempt.
      await adoptFor(attempt, runtime.session, () => runtime.auth.verifyCode(address, parsed.data));
    });
  };

  const choosePin = () => {
    const address = checkedEmail();
    if (!address) return;
    attempts.cancel();
    setBusy(false);
    setError(null);
    setPin("");
    setStep("pin");
  };

  const signInWithPin = (value: string) => {
    if (value.length !== PIN_LENGTH) return setError("errors.known.sixDigits");
    setPin(""); // sent once, kept nowhere: a wrong PIN is typed again
    const address = email;
    void run(async (attempt) => {
      // exactly as for a code session; the call itself is aborted when the attempt is overtaken
      await adoptFor(attempt, runtime.session, (signal) => pinSignIn(address, value, { signal }));
    });
  };

  const otherAddress = () => {
    attempts.cancel(); // whatever was under way for the old address is never adopted
    wait.clear();
    setBusy(false);
    setError(null);
    setResent(false);
    setPin("");
    setStep("email");
  };

  return (
    <SafeAreaView style={[styles.screen, light]}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          <Text variant="display">{APP_NAME}</Text>
          {runtime.config.environment === "production" ? null : (
            <Text tone="ink2" variant="small">
              {t("mobile.shell.testEnvironment")} · {runtime.config.environment}
            </Text>
          )}
          <WipeProblem runtime={runtime} />

          {step === "email" ? (
            <>
              <Text>{t("signIn.emailHint")}</Text>
              <TextInput
                accessibilityLabel={t("signIn.emailLabel")}
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                editable={!busy}
                inputMode="email"
                onChangeText={setEmail}
                onSubmitEditing={sendCode}
                placeholder={t("signIn.emailPlaceholder")}
                placeholderTextColor={colors.ink3}
                returnKeyType="send"
                style={shared.input}
                textContentType="emailAddress"
                value={email}
              />
              <Button busy={busy} label={t("signIn.sendCode")} onPress={sendCode} />
              <Text style={styles.or} tone="ink3" variant="small">
                {t("mobile.security.signIn.or")}
              </Text>
              <Button
                disabled={busy}
                icon="lock"
                kind="secondary"
                label={t("pin.usePin")}
                onPress={choosePin}
              />
              <Text tone="ink2" variant="small">
                {t("mobile.security.signIn.pinIntro")}
              </Text>
            </>
          ) : step === "code" ? (
            <>
              <Text variant="headline">{t("signIn.codeTitle")}</Text>
              <Text>{t("signIn.codeSubtitle", { email })}</Text>
              <TextInput
                accessibilityLabel={t("signIn.codeLabel")}
                autoComplete="one-time-code"
                autoFocus
                editable={!busy}
                inputMode="numeric"
                maxLength={SIGN_IN_CODE_FIELD_LENGTH}
                onChangeText={setCode}
                onSubmitEditing={verify}
                placeholder={SIGN_IN_CODE_EXAMPLE}
                placeholderTextColor={colors.ink3}
                returnKeyType="done"
                style={shared.input}
                textContentType="oneTimeCode"
                value={code}
              />
              <Button busy={busy} label={t("signIn.verify")} onPress={verify} />
              {resent ? (
                <Text tone="ink2" variant="small">
                  {t("signIn.resent")}
                </Text>
              ) : null}
              <Button
                disabled={busy || secondsLeft > 0}
                kind="quiet"
                label={
                  secondsLeft > 0
                    ? t("signIn.resendIn", { seconds: secondsLeft })
                    : t("signIn.resend")
                }
                onPress={resend}
              />
              <Button
                disabled={busy}
                kind="quiet"
                label={t("signIn.changeEmail")}
                onPress={otherAddress}
              />
            </>
          ) : (
            <>
              <Text variant="headline">{t("pin.welcomeBack")}</Text>
              <Text>{t("pin.enterFor", { email })}</Text>
              <PinPad
                disabled={busy}
                label={t("pin.enter")}
                onChange={(value) => {
                  setPin(value);
                  if (value.length > 0) setError(null);
                }}
                onComplete={signInWithPin}
                refused={pinRefused(error)}
                value={pin}
              />
              {busy ? <ActivityIndicator color={colors.accentFg} /> : null}
              <Button disabled={busy} kind="quiet" label={t("pin.useCode")} onPress={sendCode} />
              <Button disabled={busy} kind="quiet" label={t("pin.notYou")} onPress={otherAddress} />
            </>
          )}

          <RobotCheckView baseUrl={runtime.config.apiBaseUrl} check={robot} />
          {error ? (
            <Text accessibilityLiveRegion="polite" tone="danger" variant="small">
              {t(error)}
            </Text>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <PrivacyCover shown={!active && step === "pin"} />
    </SafeAreaView>
  );
}

/**
 * A wipe that did not finish is never silent, also when the session ended by itself (a refused renewal): the
 * previous session may still be on this device. Trying again deletes it again (the next launch also deletes it
 * before reading anything, unless the install marker could not be taken away either: auth/session.ts).
 */
function WipeProblem({ runtime }: { runtime: Runtime }) {
  const styles = useStyles();
  const t = useTranslations();
  const incomplete = useWipeIncomplete(runtime.session);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!incomplete) return null;
  const retry = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await runtime.session.finishWipe();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View accessibilityLiveRegion="polite" style={styles.problem}>
      <Text tone="danger" variant="small">
        {t(failed ? "mobile.security.wipe.problemAgain" : "mobile.security.wipe.problem")}
      </Text>
      <Button busy={busy} label={t("common.retry")} onPress={() => void retry()} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  fill: { flex: 1 },
  form: { flexGrow: 1, justifyContent: "center", padding: spacing.gutter, gap: space.lg },
  problem: { gap: space.sm },
  or: { textAlign: "center" },
}));
