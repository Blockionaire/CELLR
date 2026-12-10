"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ERROR_MESSAGES } from "@cellr/domain";
import { ApiError, errorMessage } from "@/lib/api";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Sheet } from "@/ui/sheet";
import { useDeleteAccount, useRequestAccountDeletion, useWithdrawAccountDeletion } from "./hooks";

/** The one thing here that cannot be undone, so it asks for the person's own email address. */
export function DeleteAccountSheet({
  open,
  onClose,
  email,
}: {
  open: boolean;
  onClose: () => void;
  email: string;
}) {
  const t = useTranslations("profile");
  const tc = useTranslations("common");
  const te = useTranslations();
  const remove = useDeleteAccount();
  const request = useRequestAccountDeletion();
  const withdraw = useWithdrawAccountDeletion();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  // the privacy ledger could not be written (nothing was deleted): the deletion can be registered instead
  const [later, setLater] = useState<"offer" | "done" | "withdrawn" | null>(null);
  const matches = typed.trim().toLowerCase() === email.toLowerCase();
  // Cancelled means forgotten: opening it again starts empty.
  const close = () => {
    setTyped("");
    setError(null);
    setLater(null);
    onClose();
  };

  async function confirm() {
    setError(null);
    try {
      await remove.mutateAsync(typed.trim());
      // Full reload on purpose: no cached page of this account may survive.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/sign-in");
    } catch (e) {
      setError(errorMessage(e, (k) => te(k), ERROR_MESSAGES));
      if (e instanceof ApiError && e.code === "TRY_LATER") setLater("offer");
    }
  }

  async function unregister() {
    setError(null);
    try {
      await withdraw.mutateAsync();
      setLater("withdrawn");
    } catch (e) {
      setError(errorMessage(e, (k) => te(k), ERROR_MESSAGES));
    }
  }

  async function register() {
    setError(null);
    try {
      await request.mutateAsync(typed.trim());
      setLater("done");
    } catch (e) {
      setError(errorMessage(e, (k) => te(k), ERROR_MESSAGES));
    }
  }

  return (
    <Sheet open={open} onClose={close} title={t("deleteAccountTitle")} closeLabel={tc("close")}>
      {open && (
        <div className="flex flex-col gap-5">
          <p className="text-body text-ink-2">{t("deleteAccountBody")}</p>
          <Field
            label={t("deleteAccountConfirmLabel")}
            type="email"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          {error && later !== "done" && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}
          {later === "offer" && (
            <div className="flex flex-col gap-2">
              <p className="text-small text-ink-2">{t("deleteAccountLaterBody")}</p>
              <Button
                variant="secondary"
                size="lg"
                block
                disabled={!matches}
                loading={request.isPending}
                onClick={register}
              >
                {t("deleteAccountLater")}
              </Button>
            </div>
          )}
          {later === "done" && (
            <div className="flex flex-col gap-2">
              <p role="status" className="text-small text-ink-2">
                {t("deleteAccountLaterDone")}
              </p>
              <Button
                variant="secondary"
                size="lg"
                block
                loading={withdraw.isPending}
                onClick={unregister}
              >
                {t("deleteAccountLaterWithdraw")}
              </Button>
            </div>
          )}
          {later === "withdrawn" && (
            <p role="status" className="text-small text-ink-2">
              {t("deleteAccountLaterWithdrawn")}
            </p>
          )}
          <div className="flex flex-col gap-2">
            <Button variant="secondary" size="lg" block onClick={close}>
              {tc("cancel")}
            </Button>
            <Button
              variant="danger"
              size="lg"
              block
              disabled={!matches}
              loading={remove.isPending}
              onClick={confirm}
            >
              {t("deleteAccountConfirm")}
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
