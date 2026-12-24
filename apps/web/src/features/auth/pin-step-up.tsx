"use client";

import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { ERROR_MESSAGES, isCompleteSignInCode, OtpCodeSchema, type PinStatus } from "@cellr/domain";
import { api, errorMessage } from "@/lib/api";
import { Button } from "@/ui/button";
import { CodeField } from "@/ui/field";
import { RobotCheckStopped, useRobotCheck } from "./robot-check";

/**
 * Before a PIN is set or changed: confirm it is you with a code sent to your email (`POST /me/pin/code`, then
 * `POST /me/pin/confirm`). Not needed right after signing in with an emailed code; a PIN sign-in never counts.
 */
export function PinStepUp({
  email,
  onConfirmed,
}: {
  email: string | null;
  onConfirmed: () => void;
}) {
  const t = useTranslations("pin");
  const te = useTranslations();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const message = (e: unknown) => errorMessage(e, (k) => te(k), ERROR_MESSAGES);

  const robot = useRobotCheck();
  const send = useMutation({
    mutationFn: async () => {
      const captchaToken = await robot.token();
      return api.post("/me/pin/code", captchaToken ? { captchaToken } : {});
    },
    meta: { refresh: false },
  });
  const confirm = useMutation({
    mutationFn: (value: string) => api.post<PinStatus>("/me/pin/confirm", { code: value }),
    meta: { refresh: false },
  });

  async function sendCode() {
    setError(null);
    try {
      await send.mutateAsync();
      setSent(true);
      setCode("");
    } catch (e) {
      if (!(e instanceof RobotCheckStopped)) setError(message(e));
    }
  }

  async function confirmCode(raw: string, event?: FormEvent) {
    event?.preventDefault();
    if (confirm.isPending) return;
    const parsed = OtpCodeSchema.safeParse(raw);
    if (!parsed.success) return setError(te("errors.known.otpCode"));
    setError(null);
    try {
      await confirm.mutateAsync(parsed.data);
      setCode("");
      onConfirmed();
    } catch (e) {
      // What was typed stays, as at sign-in: if the code is longer than expected, the rest can still follow.
      setError(message(e));
    }
  }

  const to = email ?? "";
  return (
    <div className="flex flex-col gap-4" data-testid="pin-step-up">
      <h3 className="font-display text-title">{t("stepUpTitle")}</h3>
      {!sent ? (
        <>
          <p className="text-body text-ink-2">{t("stepUpBody", { email: to })}</p>
          {error && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}
          <Button loading={send.isPending} onClick={() => void sendCode()}>
            {t("stepUpSend")}
          </Button>
        </>
      ) : (
        <form
          onSubmit={(e) => void confirmCode(code, e)}
          noValidate
          className="flex flex-col gap-4"
        >
          <p className="text-body text-ink-2">{t("stepUpSent", { email: to })}</p>
          <CodeField
            label={t("stepUpCode")}
            autoFocus
            error={error}
            value={code}
            onChange={(e) => {
              const value = e.target.value;
              setCode(value);
              if (isCompleteSignInCode(value)) void confirmCode(value);
            }}
          />
          <Button type="submit" loading={confirm.isPending}>
            {t("stepUpConfirm")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={send.isPending}
            onClick={() => void sendCode()}
          >
            {t("stepUpResend")}
          </Button>
        </form>
      )}
      {robot.box}
    </div>
  );
}
