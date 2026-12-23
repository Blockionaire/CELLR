import {
  formatMoney,
  formatVintage,
  type BottleActionResult,
  type VintageDetail,
} from "@cellr/domain";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { Button } from "../../ui/button";
import { Icon } from "../../ui/icon";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, space } from "../../ui/tokens";
import type { Place } from "../../api/cellar";
import { bottleToOpen, settledOpen, type CellarWrites } from "./actions";
import { spotOf } from "./detail";
import type { Write } from "./hooks";
import { Sheet } from "../../ui/sheet";
import { Notice } from "../../ui/states";
import { useErrorText } from "./parts";

export interface Opened {
  bottleId: string;
  /** Where it was, for Undo. */
  previous: Place;
  /** Bottles of this vintage left after it. */
  remaining: number;
  /** The first try had gone through; this one only confirmed it. */
  repeated: boolean;
}

/**
 * OPEN A BOTTLE, as the web's sheet (apps/web/src/features/cellar/open-bottle-sheet.tsx): which one (the easiest to
 * reach is chosen already), then "Open it". A failure stays on the sheet with its reason; trying again sends the
 * same bottle, and once an attempt may have gone through the choice is held to that bottle, so nothing is opened
 * twice. Closing after such an attempt fetches the cellar again, so the page shows what really happened.
 */
export function OpenSheet({
  onClose,
  detail,
  writes,
  write,
  onOpened,
}: {
  onClose: () => void;
  detail: VintageDetail;
  writes: CellarWrites;
  /**
   * The page's own write, so that it outlives the sheet: an open still on its way when the sheet is closed is not
   * forgotten, and opening the sheet again sends nothing until it has its answer (write.ts). The page resets it
   * when it opens the sheet.
   */
  write: Write<BottleActionResult | true>;
  onOpened: (opened: Opened) => void;
}) {
  const styles = useStyles();
  const t = useTranslations("openBottle");
  const tVintage = useTranslations("vintage");
  const tCellar = useTranslations("mobile.cellar");
  const locale = useLocale();
  const errorMessage = useErrorText();
  const [chosen, setChosen] = useState<string | null>(null);

  // The bottle the last attempt was for. Once that attempt may have gone through, a retry is for this very bottle,
  // also when the list was fetched again meanwhile and no longer has it: never for the next one in the list.
  const [attempted, setAttempted] = useState<VintageDetail["bottles"][number] | null>(null);

  const bottles = detail.bottles;
  const locked = write.state.status === "failed" && write.state.uncertain;
  const held = locked || (write.state.status === "pending" && write.state.uncertain);
  const selected = bottleToOpen(bottles, chosen, held ? attempted : null);
  const busy = write.state.status === "pending";

  const close = () => {
    if (locked) void writes.refresh(); // it may have been opened: show what the server holds
    onClose();
  };

  const submit = async () => {
    if (!selected) return;
    setAttempted(selected);
    const remaining = bottles.filter((b) => b.id !== selected.id).length;
    const outcome = await write.run(() => writes.open(selected.id), settledOpen);
    if (outcome.status !== "done") return;
    onOpened({
      bottleId: selected.id,
      previous:
        outcome.result === true
          ? { locationId: selected.locationId, row: selected.row, col: selected.col }
          : outcome.result.previous,
      remaining,
      repeated: outcome.repeated,
    });
  };

  const where = (bottle: (typeof bottles)[number]) => {
    const spot = spotOf(bottle);
    return spot
      ? `${spot.label} · ${tVintage("spot", { row: spot.row, col: spot.col })}`
      : tVintage("notPlaced");
  };

  return (
    <Sheet
      footer={
        <Button
          busy={busy}
          disabled={!selected}
          label={t("submit")}
          onPress={() => void submit()}
        />
      }
      onClose={close}
      open
      subtitle={`${detail.wine.name} ${formatVintage(detail.year)}`}
      title={t("title")}
    >
      {bottles.length > 1 ? (
        <View accessibilityRole="radiogroup" style={styles.list}>
          <Text tone="ink2" variant="small" weight="medium">
            {t("which")}
          </Text>
          {bottles.map((bottle, i) => {
            const isSelected = bottle.id === selected?.id;
            const price =
              bottle.priceCents === null
                ? null
                : formatMoney(bottle.priceCents, bottle.currency, locale);
            return (
              <Pressable
                accessibilityHint={locked && !isSelected ? tCellar("open.locked") : undefined}
                accessibilityLabel={[where(bottle), i === 0 ? t("easiest") : null, price]
                  .filter(Boolean)
                  .join(", ")}
                accessibilityRole="radio"
                accessibilityState={{ checked: isSelected, disabled: locked && !isSelected }}
                disabled={locked || busy}
                key={bottle.id}
                onPress={() => setChosen(bottle.id)}
                style={[styles.option, isSelected ? styles.optionOn : null]}
              >
                <View style={styles.optionText}>
                  <Text>{where(bottle)}</Text>
                  {i === 0 ? (
                    <Text tone="ink2" variant="caption">
                      {t("easiest")}
                    </Text>
                  ) : null}
                </View>
                {price ? (
                  <Text tone="ink2" variant="small">
                    {price}
                  </Text>
                ) : null}
                {isSelected ? <Icon name="checkmark.circle.fill" size={20} /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : selected ? (
        <View style={styles.single}>
          <Text>{where(selected)}</Text>
        </View>
      ) : null}

      {write.state.status === "failed" ? (
        <Notice
          message={errorMessage(write.state.error)}
          note={write.state.uncertain ? tCellar("open.uncertain") : null}
        />
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.sm },
  option: {
    minHeight: MIN_TOUCH + 12,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radii.tile,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.surface,
  },
  optionOn: { borderColor: colors.accentFg, backgroundColor: colors.raised },
  optionText: { flex: 1, gap: space.xxs },
  single: { padding: space.lg, borderRadius: radii.tile, backgroundColor: colors.raised },
}));
