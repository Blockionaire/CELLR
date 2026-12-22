import { EmailSchema, OtpCodeSchema } from "@cellr/domain";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { APP_NAME } from "../config/app-name";
import { getRuntime, type Runtime } from "../runtime";
import { signInMessage } from "../ui/copy";
import { useTheme } from "../ui/theme";
import { useSession, useWipeIncomplete } from "../ui/use-session";

/**
 * Sign-in with the e-mail code, straight against Supabase Auth (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.1). The
 * address and the code are checked with the same schemas the web app uses, then handed to the Auth gateway; the
 * session that comes back goes to the session manager, which writes it to the Keychain before the app uses it.
 */
export default function SignInScreen() {
  const result = getRuntime();
  if (!result.ok) return <ConfigProblem problems={result.problems} />;
  return <SignIn runtime={result.runtime} />;
}

/** A build without (valid) configuration says which variables are wrong, by name, and does nothing else. */
function ConfigProblem({ problems }: { problems: readonly string[] }) {
  const { shared } = useTheme();
  return (
    <SafeAreaView style={shared.screen}>
      <ScrollView contentContainerStyle={styles.form}>
        <Text style={shared.title}>Configuration needed</Text>
        <Text style={shared.muted}>
          This build cannot reach CELLR. Set the variables below (see the app&apos;s README) and
          start again.
        </Text>
        {problems.map((problem) => (
          <Text key={problem} style={shared.error}>
            {problem}
          </Text>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function SignIn({ runtime }: { runtime: Runtime }) {
  const { colors, shared } = useTheme();
  const t = useTranslations("mobile.shell");
  const { status } = useSession(runtime.session);
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const sendCode = () => {
    const parsed = EmailSchema.safeParse(email);
    if (!parsed.success) return setError("Enter your email address.");
    void run(async () => {
      await runtime.auth.sendCode(parsed.data);
      setEmail(parsed.data);
      setCode("");
      setStep("code");
    });
  };

  const verify = () => {
    const parsed = OtpCodeSchema.safeParse(code);
    if (!parsed.success) return setError("Enter the 6-digit code from your email.");
    void run(async () => {
      const tokens = await runtime.auth.verifyCode(email, parsed.data);
      await runtime.session.adopt(tokens); // the Keychain first; the guard in the layout then shows the cellar
    });
  };

  return (
    <SafeAreaView style={shared.screen}>
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          <Text style={shared.title}>{APP_NAME}</Text>
          {runtime.config.environment === "production" ? null : (
            <Text style={shared.muted}>
              {t("testEnvironment")} · {runtime.config.environment}
            </Text>
          )}
          <WipeProblem runtime={runtime} />

          {step === "email" ? (
            <>
              <Text style={shared.body}>Sign in with your email. We&apos;ll send you a code.</Text>
              <TextInput
                accessibilityLabel="Email address"
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                editable={!busy}
                inputMode="email"
                onChangeText={setEmail}
                onSubmitEditing={sendCode}
                placeholder="you@example.com"
                placeholderTextColor={colors.ink3}
                returnKeyType="send"
                style={shared.input}
                textContentType="emailAddress"
                value={email}
              />
              <Button busy={busy} label="Send code" onPress={sendCode} />
            </>
          ) : (
            <>
              <Text style={shared.body}>Enter the 6-digit code we sent to {email}.</Text>
              <TextInput
                accessibilityLabel="Sign-in code"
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
              <Button busy={busy} label="Sign in" onPress={verify} />
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => {
                  setError(null);
                  setStep("email");
                }}
              >
                <Text style={shared.link}>Use another address</Text>
              </Pressable>
            </>
          )}

          {error ? (
            <Text accessibilityLiveRegion="polite" style={shared.error}>
              {error}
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
  const { shared } = useTheme();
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
      <Text style={shared.error}>
        The previous session could not be removed from this device completely.
        {failed ? " It still could not be removed." : ""} Try again before anyone else uses this
        phone.
      </Text>
      <Button busy={busy} label="Try again" onPress={() => void retry()} />
    </View>
  );
}

function Button({ busy, label, onPress }: { busy: boolean; label: string; onPress: () => void }) {
  const { colors, shared } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={[shared.button, busy && shared.buttonDisabled]}
    >
      {busy ? (
        <ActivityIndicator color={colors.accentInk} />
      ) : (
        <Text style={shared.buttonText}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  form: { flexGrow: 1, justifyContent: "center", padding: 24, gap: 16 },
  problem: { gap: 8 },
});
