import { MAX_BOTTLES_PER_ADD, todayLocal } from "@cellr/domain";
import { useState } from "react";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { Button } from "../../ui/button";
import { Stepper } from "../../ui/stepper";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { currencySymbol, type Translate } from "./copy";
import type { DetailsProblem, DetailsText } from "./details";
import { TextField } from "./fields";

/**
 * HOW MANY BOTTLES, WHAT EACH COST AND WHEN THEY WERE BOUGHT: the fields add by hand has (features/add/details.ts
 * checks them: 1 to MAX_BOTTLES_PER_ADD, a price that reads as money, a real day not in the future), shared by add
 * by hand, the single scan and every photo of a batch scan, so the three never differ.
 */
export function CountPriceDate({
  details,
  onChange,
  problem,
  currency,
  t,
  disabled = false,
}: {
  details: DetailsText;
  onChange: (details: DetailsText) => void;
  problem: DetailsProblem | null;
  currency: string;
  t: Translate;
  /** Shown, not changed: a save of them may have gone through, and is sent again as it was. */
  disabled?: boolean;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const [more, setMore] = useState(details.date !== "");
  const set = (patch: Partial<DetailsText>) => onChange({ ...details, ...patch });
  const today = todayLocal();
  return (
    <View style={styles.fields}>
      <Stepper
        disabled={disabled}
        label={t("addBottle.quantityLabel")}
        max={MAX_BOTTLES_PER_ADD}
        onChange={(quantity) => set({ quantity })}
        value={details.quantity}
      />
      {problem === "quantity" ? (
        <Text tone="danger" variant="small">
          {t("mobile.add.fields.quantityError", { max: MAX_BOTTLES_PER_ADD })}
        </Text>
      ) : null}
      <TextField
        disabled={disabled}
        error={problem === "price" ? t("addBottle.priceError") : null}
        hint={t("addBottle.priceHint")}
        inputMode="decimal"
        keyboardType="decimal-pad"
        label={t("addBottle.priceLabel", { symbol: currencySymbol(currency, locale) })}
        onChange={(price) => set({ price })}
        returnKeyType="done"
        value={details.price}
      />
      {more ? (
        <View style={styles.fields}>
          <TextField
            autoCorrect={false}
            disabled={disabled}
            error={problem === "date" ? t("mobile.add.fields.dateError", { example: today }) : null}
            hint={t("mobile.add.fields.dateHint", { example: today })}
            inputMode="numeric"
            keyboardType="numbers-and-punctuation"
            label={t("addBottle.dateLabel")}
            maxLength={10}
            onChange={(date) => set({ date })}
            placeholder={today}
            returnKeyType="done"
            value={details.date}
          />
          <Button
            disabled={disabled}
            kind="quiet"
            label={t("mobile.add.fields.today")}
            onPress={() => set({ date: today })}
          />
        </View>
      ) : (
        <Button
          disabled={disabled}
          kind="quiet"
          label={t("addBottle.moreDetails")}
          onPress={() => setMore(true)}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  fields: { gap: space.lg },
}));
