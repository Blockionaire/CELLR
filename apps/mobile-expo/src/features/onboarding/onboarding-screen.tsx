import { startingCurrency, type HouseholdSummary, type Me } from "@cellr/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Switch, View } from "react-native";
import type { WriteFaults } from "../../api/faults";
import { useLocale, useTranslations } from "use-intl";
import { fetchMe } from "../../api/cellar";
import { meKey } from "../../api/keys";
import { updateProfile } from "../../api/me";
import { useRouter } from "expo-router";
import { CurrencyChoice, useDeviceCurrency } from "../account/currency-choice";
import { DELETE_ACCOUNT_ROUTES } from "../account/routes";
import { useSignOut } from "../account/use-sign-out";
import { getRuntime, type Runtime } from "../../runtime";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useSession } from "../../ui/use-session";
import type { Translate } from "../places/copy";
import { createWriteRunner, type WriteRunner } from "../places/writes";
import { Segmented, TickBox } from "../../ui/choice";
import { Field } from "../../ui/field";
import { createHouseholdChooser, type ChooseResult, type HouseholdChooser } from "./household";
import { listWish } from "./list-wish";
import {
  checkCode,
  checkHouseholdName,
  checkName,
  checkText,
  failureText,
  nextStep,
  onboardingSteps,
  type Step,
} from "./steps";

/**
 * ONBOARDING (WP7): someone signed in whose `GET /me` names no active household. The 18+ confirmation, a name,
 * whether there is a list to bring over, then a household: start one, join one with an invite code, or open one they already belong to. Once `GET /me` names an
 * active household, the root layout's guard moves the person on to Home; this screen only ever puts that answer in
 * the cache (features/onboarding/household.ts), it never navigates. The rules are in steps.ts and household.ts.
 */
export function OnboardingScreen() {
  const result = getRuntime();
  const runtime = result.ok ? result.runtime : null;
  const session = useSession(runtime ? runtime.session : null);
  const userId = session.status === "signedIn" ? session.userId : null;
  const me = useQuery({
    queryKey: meKey(userId ?? ""),
    queryFn: ({ signal }) =>
      runtime ? fetchMe(runtime.api, signal) : Promise.reject(new Error("no runtime")),
    enabled: userId !== null && runtime !== null,
  });
  if (!runtime || !userId) return null; // signed out: the guard takes this screen away
  // The guard opens onboarding only on a definite answer of `GET /me`, so it is there; a gap shows a spinner.
  if (!me.data) return <Opening runtime={runtime} />;
  // Keyed by the person: another sign-in starts onboarding again, with nothing typed or chosen by the one before.
  return <Onboarding key={userId} me={me.data} runtime={runtime} userId={userId} />;
}

function useText(): Translate {
  return useTranslations() as unknown as Translate;
}

/** Whether this screen, for this person, is still the one on screen: checked before anything is shown after a wait. */
function useCurrent(runtime: Runtime, userId: string): () => boolean {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return () => mounted.current && runtime.session.getSnapshot().userId === userId;
}

function Onboarding({ runtime, userId, me }: { runtime: Runtime; userId: string; me: Me }) {
  const t = useText();
  const styles = useStyles();
  const client = useQueryClient();
  const { signingOut, signOut } = useSignOut(runtime);
  // The steps this person has, counted once: a name given on the way does not renumber them.
  const [steps] = useState<Step[]>(() => onboardingSteps(me));
  const [step, setStep] = useState<Step>("age");
  const [checking, setChecking] = useState(false);
  /** There is a list to bring over: the import opens once there is a household (list-wish.ts). */
  const [bringing, setBringing] = useState(false);

  const checkAgain = async () => {
    setChecking(true);
    try {
      await client.refetchQueries({ queryKey: meKey(userId) });
    } finally {
      setChecking(false);
    }
  };

  const footer = (
    <View style={styles.footer}>
      <Button
        accessibilityHint={t("mobile.onboarding.checkAgainHint")}
        busy={checking}
        kind="quiet"
        label={t("mobile.onboarding.checkAgain")}
        onPress={() => void checkAgain()}
      />
      <Button
        busy={signingOut}
        kind="quiet"
        label={signingOut ? t("mobile.shell.signingOut") : t("mobile.shell.signOut")}
        onPress={() => void signOut()}
      />
      <DeleteAccountLink t={t} />
    </View>
  );

  const current = steps.indexOf(step) + 1;
  return (
    <Screen>
      <View style={styles.head}>
        <Eyebrow>{t("onboarding.stepOf", { current, total: steps.length })}</Eyebrow>
        {step === "age" ? <Text variant="display">{t("mobile.onboarding.title")}</Text> : null}
      </View>
      {step === "age" ? (
        <AgeStep onDone={() => setStep(nextStep(steps, "age"))} t={t} />
      ) : step === "name" ? (
        <NameStep
          initial={me.displayName ?? ""}
          onDone={() => setStep(nextStep(steps, "name"))}
          runtime={runtime}
          t={t}
          userId={userId}
        />
      ) : step === "list" ? (
        <ListStep
          onDone={(bring) => {
            // "No" also takes back an earlier "Yes": this screen may have crashed and begun again since
            if (bring) listWish.want(userId);
            else listWish.clear();
            setBringing(bring);
            setStep(nextStep(steps, "list"));
          }}
          t={t}
        />
      ) : (
        <>
          {bringing ? <Text tone="ink2">{t("mobile.onboarding.list.next")}</Text> : null}
          <HouseholdStep me={me} runtime={runtime} t={t} userId={userId} />
        </>
      )}
      {footer}
    </Screen>
  );
}

/** Waiting for `GET /me`: a spinner, and the way out. */
function Opening({ runtime }: { runtime: Runtime }) {
  const t = useText();
  const { signingOut, signOut } = useSignOut(runtime);
  return (
    <Screen>
      <Loading label={t("mobile.onboarding.loading")} />
      <Button
        busy={signingOut}
        kind="quiet"
        label={signingOut ? t("mobile.shell.signingOut") : t("mobile.shell.signOut")}
        onPress={() => void signOut()}
      />
      <DeleteAccountLink t={t} />
    </Screen>
  );
}

/**
 * Deleting the account, next to signing out: every signed-in person can reach it, also without a household, having
 * declined the 18+ step or stopped halfway (App Store guideline 5.1.1(v); features/account/routes.ts).
 */
function DeleteAccountLink({ t }: { t: Translate }) {
  const router = useRouter();
  return (
    <Button
      accessibilityHint={t("mobile.profile.deleteAccount.rowHint")}
      kind="quiet"
      label={t("mobile.profile.deleteAccount.row")}
      onPress={() => router.push(DELETE_ACCOUNT_ROUTES.onboarding)}
    />
  );
}

/**
 * "I am 18 or older": required to go on. Kept in this screen's memory only, and said so: nothing on the server can
 * record it yet (steps.ts).
 */
function AgeStep({ onDone, t }: { onDone: () => void; t: Translate }) {
  const [adult, setAdult] = useState(false);
  const [tried, setTried] = useState(false);
  return (
    <Card>
      <Text variant="headline">{t("mobile.onboarding.age.title")}</Text>
      <Text tone="ink2">{t("mobile.onboarding.age.body")}</Text>
      <TickBox checked={adult} label={t("mobile.onboarding.age.confirm")} onChange={setAdult} />
      {tried && !adult ? (
        <Text accessibilityLiveRegion="assertive" tone="danger" variant="small">
          {t("mobile.onboarding.age.required")}
        </Text>
      ) : null}
      <Button
        label={t("common.continue")}
        onPress={() => {
          setTried(true);
          if (adult) onDone();
        }}
      />
      <Text tone="ink2" variant="small">
        {t("mobile.onboarding.age.notKept")} {t("mobile.onboarding.age.under")}
      </Text>
    </Card>
  );
}

/** What to call the person: `PATCH /me { displayName, locale }`, as the web sends it. */
function NameStep({
  runtime,
  userId,
  initial,
  onDone,
  t,
}: {
  runtime: Runtime;
  userId: string;
  initial: string;
  onDone: () => void;
  t: Translate;
}) {
  const client = useQueryClient();
  const locale = useLocale();
  const current = useCurrent(runtime, userId);
  const runner = useRef<WriteRunner | null>(null);
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const check = checkName(name);
    if (!check.ok) return setError(checkText(t, check.key));
    runner.current ??= createWriteRunner({ refresh: async () => undefined, current });
    if (runner.current.busy()) return;
    setBusy(true);
    setError(null);
    const result = await runner.current.run(() =>
      updateProfile(runtime.api, { displayName: check.value.displayName, locale }),
    );
    if (result.status === "dropped" || result.status === "refused") return;
    setBusy(false);
    if (result.status === "failed") return setError(failureText(t, result.error));
    client.setQueryData(meKey(userId), result.value);
    onDone();
  };

  return (
    <Card>
      <Text variant="headline">{t("onboarding.nameTitle")}</Text>
      <Text tone="ink2">{t("onboarding.nameSubtitle")}</Text>
      <Field
        autoCapitalize="words"
        autoComplete="given-name"
        disabled={busy}
        error={error}
        label={t("onboarding.nameLabel")}
        maxLength={40}
        onChange={setName}
        onSubmit={() => void save()}
        placeholder={t("onboarding.namePlaceholder")}
        textContentType="givenName"
        value={name}
      />
      <Button
        needsConnection
        busy={busy}
        label={t("common.continue")}
        onPress={() => void save()}
      />
    </Card>
  );
}

/** "Do you already have a list?": the backup of the old Wijnkelder app is the one list that can be brought over today. */
function ListStep({ onDone, t }: { onDone: (bring: boolean) => void; t: Translate }) {
  return (
    <Card>
      <Text variant="headline">{t("mobile.onboarding.list.title")}</Text>
      <Text tone="ink2">{t("mobile.onboarding.list.body")}</Text>
      <Button label={t("mobile.onboarding.list.yes")} onPress={() => onDone(true)} />
      <Button
        kind="secondary"
        label={t("mobile.onboarding.list.no")}
        onPress={() => onDone(false)}
      />
      <Text tone="ink2" variant="small">
        {t("mobile.onboarding.list.later")}
      </Text>
    </Card>
  );
}

type Mode = "create" | "join";

/** What the household step says after an attempt. */
interface Outcome {
  error: string | null;
  /** What trying again does, after an attempt that may have gone through. */
  note: string | null;
  /** A household to open: one the code was for and the person already belongs to, or one made but not opened. */
  offer: HouseholdSummary | null;
  /** Why `offer` is offered. */
  offerText: string | null;
}

const NOTHING: Outcome = { error: null, note: null, offer: null, offerText: null };

/**
 * Start a household, join one with a code, or open one the person already belongs to. When it is done the guard
 * moves the person on; until then every outcome is said here in plain words.
 */
function HouseholdStep({
  runtime,
  userId,
  me,
  t,
}: {
  runtime: Runtime;
  userId: string;
  me: Me;
  t: Translate;
}) {
  const styles = useStyles();
  const client = useQueryClient();
  const current = useCurrent(runtime, userId);
  const chooser = useRef<HouseholdChooser | null>(null);
  // Made once, with the households `GET /me` listed when the step opened (household.ts, rule 3).
  chooser.current ??= createHouseholdChooser(
    {
      api: runtime.api,
      reloadMe: () =>
        client.fetchQuery({
          queryKey: meKey(userId),
          queryFn: ({ signal }) => fetchMe(runtime.api, signal),
          staleTime: 0,
        }),
      showMe: (answer) => client.setQueryData(meKey(userId), answer),
      current,
    },
    me.households,
  );
  const [mode, setMode] = useState<Mode>("create");
  const [householdName, setHouseholdName] = useState("");
  const device = useDeviceCurrency();
  // The iPhone's own currency when the households offer it, otherwise EUR; the owner can change it later.
  const [currency, setCurrency] = useState(() => startingCurrency(device));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(NOTHING);

  const show = (result: ChooseResult) => {
    if (result.status === "dropped" || result.status === "refused") return;
    setBusy(false);
    if (result.status === "done") return setOutcome(NOTHING); // the guard is moving the person on
    if (result.status === "alreadyMember")
      return setOutcome({
        ...NOTHING,
        offer: result.household,
        offerText: t("mobile.onboarding.household.alreadyMember", { name: result.household.name }),
      });
    const pending = result.pending;
    setOutcome({
      error: failureText(t, result.error),
      note: result.uncertain
        ? t(
            mode === "create"
              ? "mobile.onboarding.household.createUncertain"
              : "mobile.onboarding.household.joinUncertain",
          )
        : null,
      offer: pending,
      offerText: pending
        ? t("mobile.onboarding.household.notOpened", { name: pending.name })
        : null,
    });
  };

  const attempt = async (work: (c: HouseholdChooser) => Promise<ChooseResult>) => {
    const c = chooser.current!;
    if (c.busy()) return;
    setBusy(true);
    show(await work(c));
  };

  const submit = () => {
    if (mode === "create") {
      const check = checkHouseholdName(householdName, currency);
      if (!check.ok) return setOutcome({ ...NOTHING, error: checkText(t, check.key) });
      void attempt((c) => c.create(check.value));
    } else {
      const check = checkCode(code);
      if (!check.ok) return setOutcome({ ...NOTHING, error: checkText(t, check.key) });
      void attempt((c) => c.join(check.value.code));
    }
  };
  const open = (household: HouseholdSummary) => void attempt((c) => c.open(household));

  // A household of theirs that is not active (they had one, or the code was for one): opening it is one tap.
  const existing = me.households.filter((h) => h.id !== outcome.offer?.id);
  return (
    <>
      {existing.length > 0 ? (
        <Card>
          <Text variant="headline">{t("mobile.onboarding.household.existingTitle")}</Text>
          <Text tone="ink2">{t("mobile.onboarding.household.existingBody")}</Text>
          {existing.map((household) => (
            <Button
              needsConnection
              busy={busy}
              key={household.id}
              kind="secondary"
              label={t("mobile.onboarding.household.open", { name: household.name })}
              onPress={() => open(household)}
            />
          ))}
        </Card>
      ) : null}
      {outcome.offer ? (
        <Card>
          <Text accessibilityLiveRegion="assertive">{outcome.offerText}</Text>
          {outcome.error ? <Text tone="danger">{outcome.error}</Text> : null}
          <Button
            needsConnection
            busy={busy}
            label={t("mobile.onboarding.household.open", { name: outcome.offer.name })}
            onPress={() => open(outcome.offer!)}
          />
        </Card>
      ) : null}
      <Card>
        <Text variant="headline">{t("onboarding.householdTitle")}</Text>
        <Text tone="ink2">{t("onboarding.householdSubtitle")}</Text>
        <Segmented<Mode>
          disabled={busy}
          label={t("onboarding.modeLabel")}
          onChange={(next) => {
            setMode(next);
            setOutcome(NOTHING);
          }}
          options={[
            { value: "create", label: t("onboarding.modeCreate") },
            { value: "join", label: t("onboarding.modeJoin") },
          ]}
          value={mode}
        />
        {mode === "create" ? (
          <>
            <Field
              autoCapitalize="words"
              disabled={busy}
              error={outcome.offer ? null : outcome.error}
              label={t("onboarding.householdNameLabel")}
              maxLength={80}
              onChange={setHouseholdName}
              onSubmit={submit}
              placeholder={t("onboarding.householdNamePlaceholder")}
              value={householdName}
            />
            <CurrencyChoice
              disabled={busy}
              label={t("profile.currencyLabel")}
              onChange={setCurrency}
              value={currency}
            />
            <Text tone="ink2" variant="small">
              {t("mobile.profile.household.currencyNew")}
            </Text>
          </>
        ) : (
          <Field
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            disabled={busy}
            error={outcome.offer ? null : outcome.error}
            hint={t("onboarding.codeHint")}
            label={t("onboarding.codeLabel")}
            onChange={setCode}
            onSubmit={submit}
            placeholder={t("onboarding.codePlaceholder")}
            value={code}
          />
        )}
        {outcome.note ? (
          <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
            {outcome.note}
          </Text>
        ) : null}
        <View style={styles.submit}>
          <Button
            needsConnection
            busy={busy}
            label={
              mode === "create" ? t("onboarding.createHousehold") : t("onboarding.joinHousehold")
            }
            onPress={submit}
          />
        </View>
      </Card>
      {runtime.faults ? <DebugSwitch faults={runtime.faults} /> : null}
    </>
  );
}

// The scanner's debug switch (app/scan.tsx), here too: a person without a household cannot open the scanner, and a
// sign-out would use it up. Development builds only (runtime.ts), so English only, as the scanner's.
const DEBUG_TITLE = "Drop the next write's answer";
const DEBUG_NOTE =
  'Debug (development builds only): the server does the next write, the phone hears "offline".';

function DebugSwitch({ faults }: { faults: WriteFaults }) {
  const styles = useStyles();
  const armed = useSyncExternalStore(faults.subscribe, faults.isArmed);
  return (
    <View style={styles.debug}>
      <View style={styles.debugText}>
        <Text>{DEBUG_TITLE}</Text>
        <Text tone="ink2" variant="small">
          {DEBUG_NOTE}
        </Text>
      </View>
      <Switch
        accessibilityLabel={DEBUG_TITLE}
        onValueChange={(on) => {
          if (on) faults.dropNextWriteResponse();
        }}
        value={armed}
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  head: { gap: space.xs },
  footer: { gap: space.xs, alignItems: "center" },
  submit: { marginTop: space.xs },
  debug: { flexDirection: "row", alignItems: "center", gap: space.md },
  debugText: { flex: 1, gap: space.xxs },
}));
