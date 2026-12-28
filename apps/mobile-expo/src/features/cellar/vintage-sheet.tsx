import { formatVintage, type BottleActionResult, type VintageDetail } from "@cellr/domain";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { setBottleYear } from "../../api/cellar";
import { Button } from "../../ui/button";
import { Chip, ChipGroup } from "../../ui/chip";
import { Field } from "../../ui/field";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { spotOf } from "./detail";
import { correctedYear } from "./forms";
import { useWrite, type CellarContext } from "./hooks";
import { useErrorText } from "./parts";

/**
 * THE VINTAGE OF ONE BOTTLE, as the vintage part of the web's edit sheet (`PATCH /bottles/:id { action: "setYear" }`):
 * which bottle, and its year or non-vintage. That bottle moves to that vintage of the same wine, whose page opens; the
 * others keep theirs. Sent twice it is the same year, so trying again after a lost answer is harmless; the bottle is
 * then held, so that the second try is for the same one.
 */
export function VintageSheet({
  context,
  detail,
  onClose,
  onMoved,
  onSaid,
}: {
  context: CellarContext;
  detail: VintageDetail;
  onClose: () => void;
  /** The bottle is on this vintage's page now. */
  onMoved: (vintageId: string) => void;
  /** A real save, or "note" for an outcome that changed nothing (a Notice in the page, not the banner). */
  onSaid: (message: string, kind?: "note") => void;
}) {
  const t = useTranslations("editWine");
  const tVintage = useTranslations("vintage");
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const { runtime, writes } = context;
  const { bottles } = detail;
  const [bottleId, setBottleId] = useState(bottles[0]?.id ?? null);
  const [year, setYear] = useState(detail.year === null ? "" : String(detail.year));
  const [nonVintage, setNonVintage] = useState(detail.year === null);
  const [problem, setProblem] = useState(false);
  const save = useWrite<BottleActionResult>();
  const busy = save.state.status === "pending";
  const uncertain = save.state.status === "failed" && save.state.uncertain;

  const submit = async () => {
    if (busy || !bottleId) return;
    const next = correctedYear(year, nonVintage, new Date().getFullYear());
    setProblem(next === undefined);
    if (next === undefined) return;
    if (next === detail.year && !uncertain) {
      onSaid(tCellar("edit.nothing"), "note");
      return;
    }
    const outcome = await save.run(() => setBottleYear(runtime.api, bottleId, next));
    if (outcome.status !== "done") return;
    const { vintageId } = outcome.result;
    if (vintageId && vintageId !== detail.vintageId) onMoved(vintageId);
    else {
      void writes.refresh().catch(() => undefined);
      onSaid(t("saved"));
    }
  };
  const close = () => {
    // It may have gone through after all: what the page shows is asked again.
    if (uncertain) void writes.refresh().catch(() => undefined);
    onClose();
  };

  return (
    <Sheet
      footer={
        <Button needsConnection busy={busy} label={t("save")} onPress={() => void submit()} />
      }
      locked={busy}
      onClose={close}
      open
      subtitle={`${detail.wine.name} ${formatVintage(detail.year)}`}
      title={t("yearSection")}
    >
      <Text tone="ink2">{t("yearOne")}</Text>
      {bottles.length > 1 ? (
        <ChipGroup radio title={t("whichBottle")}>
          {bottles.map((bottle, i) => {
            const spot = spotOf(bottle);
            const where = spot
              ? `${bottle.locationLabel} · ${tVintage("spot", { row: spot.row, col: spot.col })}`
              : (bottle.locationLabel ?? tVintage("notPlaced"));
            return (
              <Chip
                disabled={busy || uncertain}
                key={bottle.id}
                label={`${i + 1}. ${where}`}
                onPress={() => setBottleId(bottle.id)}
                role="radio"
                selected={bottle.id === bottleId}
              />
            );
          })}
        </ChipGroup>
      ) : null}
      {nonVintage ? null : (
        <Field
          autoComplete="off"
          error={problem ? t("yearError") : null}
          inputMode="numeric"
          keyboardType="number-pad"
          label={t("yearLabel")}
          maxLength={4}
          onChange={(text) => setYear(text.replace(/\D/g, ""))}
          value={year}
        />
      )}
      <Chip
        label={t("nonVintage")}
        onPress={() => setNonVintage((was) => !was)}
        selected={nonVintage}
      />
      {save.state.status === "failed" ? (
        <Notice
          message={errorMessage(save.state.error)}
          note={uncertain ? tCellar("save.uncertain") : null}
        />
      ) : null}
    </Sheet>
  );
}
