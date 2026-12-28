"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { Button } from "@/ui/button";
import { useToast } from "@/ui/toast";
import { isUnread, useContribution, type ContributionView } from "./catalog-note";

/**
 * "Help improve CELLR's shared wine list": whether the wines this person confirms may count towards the shared
 * catalogue. Only shown when the owner switched catalogue learning on; saying no also takes back what was counted.
 * A choice that could not be read is said, with a way to try again: the notes where wines are added send people here.
 */
export function CatalogSection() {
  const t = useTranslations("profile.catalog");
  const tc = useTranslations("common");
  const toast = useToast();
  const queryClient = useQueryClient();
  const status = useContribution();
  const change = useMutation({
    mutationFn: (contribute: boolean) =>
      api.put<ContributionView>("/catalog-contribution", { contribute }),
    onSuccess: (view) => {
      queryClient.setQueryData(["catalog-contribution"], view);
      toast.show(view.active ? t("switchedOn") : t("switchedOff"));
    },
    onError: () => toast.show(t("failed"), { tone: "error" }),
  });

  const view = status.data;
  if (isUnread(status))
    return (
      <Frame title={t("title")}>
        <p role="alert" className="text-small text-ink-2">
          {t("loadFailed")}
        </p>
        <Button
          size="sm"
          variant="secondary"
          loading={status.isFetching}
          onClick={() => void status.refetch()}
        >
          {tc("retry")}
        </Button>
      </Frame>
    );
  if (!view || view.mode === "off") return null;
  return (
    <Frame title={t("title")}>
      <p className="text-body text-ink-2">{t("body")}</p>
      <p className="text-small text-ink-2">{t("never")}</p>
      <p className="text-small font-medium">{view.active ? t("isOn") : t("isOff")}</p>
      <Button
        size="sm"
        variant="secondary"
        loading={change.isPending}
        onClick={() => change.mutate(!view.active)}
      >
        {view.active ? t("turnOff") : t("turnOn")}
      </Button>
    </Frame>
  );
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby="catalog-title"
      data-testid="catalog-contribution"
      className="flex flex-col items-start gap-3 rounded-card bg-surface p-5 shadow-raised ring-1 ring-hairline md:p-6"
    >
      <h2 id="catalog-title" className="mb-1 font-display text-title">
        {title}
      </h2>
      {children}
    </section>
  );
}
