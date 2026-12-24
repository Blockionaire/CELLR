"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CreateHouseholdSchema,
  ERROR_MESSAGES,
  JoinHouseholdSchema,
  nextOnboardingStep,
  UpdateProfileSchema,
  type Me,
} from "@cellr/domain";
import { checkMessage, errorMessage } from "@/lib/api";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Segmented } from "@/ui/segmented";
import { AuthHeading, AuthShell, PILL_INPUT } from "@/features/auth/auth-shell";
import { DeleteAccountSheet } from "./delete-account-sheet";
import { useCreateHousehold, useJoinHousehold, useMe, useSignOut, useUpdateProfile } from "./hooks";

type Mode = "create" | "join";

/**
 * Three short steps, then straight to value: "I am 18 or older", a household, then your name. No ten-question form.
 *
 * The age question is the iPhone app's, word for word (its onboarding-screen.tsx), and like there the answer is kept in
 * this screen's memory only: nothing on the server records it, and no date of birth is asked. It is for new people:
 * whoever has a name has been through onboarding before (somebody who left their household comes back here) and is not
 * asked. It is a question, not a lock: the API does not check it.
 *
 * Signing out and deleting the account are offered here too: the rest of the app (Profile included) opens only once
 * onboarding is done, and every signed-in person must be able to delete their account (App Store guideline 5.1.1(v)).
 */
export function OnboardingFlow({ initialMe }: { initialMe: Me }) {
  const t = useTranslations("onboarding");
  const tp = useTranslations("profile");
  const te = useTranslations();
  const router = useRouter();
  const locale = useLocale();
  const { data: me = initialMe } = useMe(initialMe);
  const [asksAge] = useState(me.displayName === null);
  const [adult, setAdult] = useState(false);
  const next = nextOnboardingStep(me);
  const step = asksAge && !adult && next !== "done" ? "age" : next;

  const [mode, setMode] = useState<Mode>("create");
  const [householdName, setHouseholdName] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState(me.displayName ?? "");
  const [error, setError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const createHousehold = useCreateHousehold();
  const joinHousehold = useJoinHousehold();
  const updateProfile = useUpdateProfile({ firstTime: me.displayName === null });
  const message = (e: unknown) => errorMessage(e, (k) => te(k), ERROR_MESSAGES);

  useEffect(() => {
    if (step === "done") {
      router.replace("/");
      router.refresh();
    }
  }, [step, router]);

  async function submitHousehold(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      if (mode === "create") {
        const parsed = CreateHouseholdSchema.safeParse({ name: householdName });
        if (!parsed.success) return setError(checkMessage(parsed.error.issues, te));
        await createHousehold.mutateAsync(parsed.data);
      } else {
        const parsed = JoinHouseholdSchema.safeParse({ code });
        if (!parsed.success) return setError(checkMessage(parsed.error.issues, te));
        await joinHousehold.mutateAsync(parsed.data);
      }
    } catch (e) {
      setError(message(e));
    }
  }

  async function submitName(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = UpdateProfileSchema.safeParse({ displayName: name, locale });
    if (!parsed.success) return setError(checkMessage(parsed.error.issues, te));
    try {
      await updateProfile.mutateAsync(parsed.data);
    } catch (e) {
      setError(message(e));
    }
  }

  const signOut = useSignOut();
  const queryClient = useQueryClient();
  async function handleSignOut() {
    try {
      await signOut.mutateAsync();
    } finally {
      queryClient.clear();
      // A full reload, as in Profile: no cached protected page may survive on a shared device.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/sign-in");
    }
  }

  // Count only the steps this person actually has: someone who already has a household only gives a name.
  const [steps] = useState(() => [
    ...(asksAge ? ["age"] : []),
    ...(next === "household" ? ["household"] : []),
    "name",
  ]);
  const total = steps.length;
  const current = step === "done" ? total : steps.indexOf(step) + 1;

  return (
    <AuthShell>
      {total > 1 ? (
        <p className="mb-4 text-center text-caption font-medium uppercase tracking-[0.18em] text-bronze">
          {t("stepOf", { current, total })}
        </p>
      ) : null}

      {step === "age" ? (
        <AgeStep onDone={() => setAdult(true)} />
      ) : step === "name" ? (
        <form onSubmit={submitName} noValidate className="flex flex-col gap-6">
          <AuthHeading title={t("nameTitle")} subtitle={t("nameSubtitle")} />
          <Field
            label={t("nameLabel")}
            autoFocus
            autoComplete="given-name"
            placeholder={t("namePlaceholder")}
            error={error}
            inputClassName={PILL_INPUT}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" size="lg" block loading={updateProfile.isPending}>
            {t("finish")}
          </Button>
        </form>
      ) : (
        <form onSubmit={submitHousehold} noValidate className="flex flex-col gap-6">
          <AuthHeading title={t("householdTitle")} subtitle={t("householdSubtitle")} />
          <Segmented<Mode>
            label={t("modeLabel")}
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
            }}
            options={[
              { value: "create", label: t("modeCreate") },
              { value: "join", label: t("modeJoin") },
            ]}
            className="self-center"
          />
          {mode === "create" ? (
            <Field
              label={t("householdNameLabel")}
              autoFocus
              placeholder={t("householdNamePlaceholder")}
              error={error}
              inputClassName={PILL_INPUT}
              value={householdName}
              onChange={(e) => setHouseholdName(e.target.value)}
            />
          ) : (
            <Field
              label={t("codeLabel")}
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={t("codePlaceholder")}
              hint={t("codeHint")}
              error={error}
              inputClassName={PILL_INPUT}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          )}
          <Button
            type="submit"
            size="lg"
            block
            loading={createHousehold.isPending || joinHousehold.isPending}
          >
            {mode === "create" ? t("createHousehold") : t("joinHousehold")}
          </Button>
        </form>
      )}

      <div className="mt-8 flex flex-wrap justify-center gap-2">
        <Button variant="ghost" size="sm" onClick={handleSignOut} loading={signOut.isPending}>
          {tp("signOut")}
        </Button>
        {me.email && (
          <Button variant="ghost" size="sm" onClick={() => setDeletingAccount(true)}>
            {tp("deleteAccount")}
          </Button>
        )}
      </div>
      {me.email && (
        <DeleteAccountSheet
          open={deletingAccount}
          onClose={() => setDeletingAccount(false)}
          email={me.email}
        />
      )}
    </AuthShell>
  );
}

/** "I am 18 or older": required to go on. */
function AgeStep({ onDone }: { onDone: () => void }) {
  const t = useTranslations("onboarding.age");
  const errorId = useId();
  const [checked, setChecked] = useState(false);
  const [tried, setTried] = useState(false);
  const missing = tried && !checked;

  function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (checked) onDone();
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <AuthHeading title={t("title")} subtitle={t("body")} />
      <div className="flex flex-col gap-1.5">
        <label className="flex min-h-14 items-center gap-3 rounded-[16px] bg-raised px-4 py-3 text-body text-ink">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            aria-invalid={missing || undefined}
            aria-describedby={missing ? errorId : undefined}
            className="size-5 shrink-0 accent-[var(--color-accent-fg)]"
          />
          {t("confirm")}
        </label>
        {missing && (
          <p id={errorId} role="alert" className="text-small text-danger">
            {t("required")}
          </p>
        )}
      </div>
      <Button type="submit" size="lg" block>
        {t("continue")}
      </Button>
      <p className="text-center text-small text-ink-2">
        {t("notKept")} {t("under")}
      </p>
    </form>
  );
}
