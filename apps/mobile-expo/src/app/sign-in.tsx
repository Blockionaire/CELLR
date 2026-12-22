import { EmailSchema, OtpCodeSchema } from "@cellr/domain";
import { useMemo, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { createPinSignIn } from "../auth/pin-sign-in";
import { APP_NAME } from "../config/app-name";
import { PinField } from "../features/security/pin-field";
import { PIN_LENGTH } from "../features/security/pin-choice";
import { getRuntime, type Runtime } from "../runtime";
import { Button } from "../ui/button";
import { signInMessage, type SignInMessageKey } from "../ui/copy";
import { Text } from "../ui/text";
import { makeStyles, useTheme } from "../ui/theme";
import { space, spacing } from "../ui/tokens";
import { useSession, useWipeIncomplete } from "../ui/use-session";

/**
 * Sign-in, in Dutch or English, with the e-mailed code straight against Supabase Auth
 * (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.1), or with the PIN through `POST /api/v1/auth/pin` and its native branch
 * (§3.1.1). The address, the code and the PIN are checked with the web's own schemas first. Either way the session
 * that comes back goes to the session manager's `adopt`, which writes it to the Keychain before the app uses it; the
 * guard in the root layout then opens the app. The PIN is kept in this screen's state only until it is sent.
 */
export default function SignInScreen() {
  const result = getRuntime();
  if (!result.ok) return <ConfigProblem problems={result.problems} />;
  return <SignIn runtime={result.runtime} />;
}

/** A build without (valid) configuration says which variables are wrong, by name, and does nothing else. */
function ConfigProblem({ problems }: { problems: readonly string[] }) {
  const styles = useStyles();
  const t = useTranslations("mobile.security.config");
  return (
    <SafeAreaView style={styles.screen}>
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
  const { colors, shared } = useTheme();
  const t = useTranslations();
  const { status } = useSession(runtime.session);
  const pinSignIn = useMemo(
    () => createPinSignIn({ baseUrl: runtime.config.apiBaseUrl }),
    [runtime.config.apiBaseUrl],
  );
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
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

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(signInMessage(failure));
    } finally {
      setBusy(false);
    }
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

  const sendCode = () => {
    const address = checkedEmail();
    if (!address) return;
    setPin("");
    void run(async () => {
      await runtime.auth.sendCode(address);
      setCode("");
      setStep("code");
    });
  };

  const verify = () => {
    const parsed = OtpCodeSchema.safeParse(code);
    if (!parsed.success) return setError("errors.known.otpCode");
    void run(async () => {
      const tokens = await runtime.auth.verifyCode(email, parsed.data);
      await runtime.session.adopt(tokens); // the Keychain first; the guard in the layout then shows the app
    });
  };

  const choosePin = () => {
    const address = checkedEmail();
    if (!address) return;
    setError(null);
    setPin("");
    setStep("pin");
  };

  const signInWithPin = (value: string) => {
    if (value.length !== PIN_LENGTH) return setError("errors.known.sixDigits");
    setPin(""); // sent once, kept nowhere: a wrong PIN is typed again
    void run(async () => {
      const tokens = await pinSignIn(email, value);
      await runtime.session.adopt(tokens); // exactly as for a code session
    });
  };

  const otherAddress = () => {
    setError(null);
    setPin("");
    setStep("email");
  };

  return (
    <SafeAreaView style={styles.screen}>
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
                maxLength={7}
                onChangeText={setCode}
                onSubmitEditing={verify}
                placeholder="123456"
                placeholderTextColor={colors.ink3}
                returnKeyType="done"
                style={shared.input}
                textContentType="oneTimeCode"
                value={code}
              />
              <Button busy={busy} label={t("signIn.verify")} onPress={verify} />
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
              <PinField
                autoFocus
                editable={!busy}
                label={t("pin.enter")}
                onChange={(value) => {
                  setPin(value);
                  if (value.length > 0) setError(null);
                }}
                onComplete={signInWithPin}
                value={pin}
              />
              <Button
                busy={busy}
                disabled={pin.length !== PIN_LENGTH}
                label={t("signIn.verify")}
                onPress={() => signInWithPin(pin)}
              />
              <Button disabled={busy} kind="quiet" label={t("pin.useCode")} onPress={sendCode} />
              <Button disabled={busy} kind="quiet" label={t("pin.notYou")} onPress={otherAddress} />
            </>
          )}

          {error ? (
            <Text accessibilityLiveRegion="polite" tone="danger" variant="small">
              {t(error)}
            </Text>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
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
