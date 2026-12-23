import { View } from "react-native";
import { useLocale } from "use-intl";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { currencySymbol } from "../add/copy";
import { TextField } from "../add/fields";
import type { Translate } from "../places/copy";
import { checkWish, type WishText } from "./writes";

/**
 * The three things a wish can say besides the wine (the web's `useWishFields`): which vintage or any, the most it
 * should cost, and a note. The same for adding one and for editing it. What is wrong shows once it was submitted.
 */
export function WishFields({
  text,
  onChange,
  currency,
  submitted,
  disabled = false,
  t,
}: {
  text: WishText;
  onChange: (text: WishText) => void;
  currency: string;
  submitted: boolean;
  disabled?: boolean;
  t: Translate;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const checked = checkWish(text);
  const wrong = submitted && !checked.ok ? checked : { year: false, price: false };
  return (
    <View style={styles.fields}>
      <TextField
        disabled={disabled}
        error={wrong.year ? t("wishlist.yearError") : null}
        hint={t("wishlist.yearHint")}
        inputMode="numeric"
        keyboardType="number-pad"
        label={t("wishlist.yearLabel")}
        maxLength={4}
        onChange={(year) => onChange({ ...text, year: year.replace(/\D/g, "") })}
        value={text.year}
      />
      <TextField
        disabled={disabled}
        error={wrong.price ? t("wishlist.priceError") : null}
        inputMode="decimal"
        keyboardType="decimal-pad"
        label={t("wishlist.priceLabel", { symbol: currencySymbol(currency, locale) })}
        onChange={(price) => onChange({ ...text, price })}
        value={text.price}
      />
      <TextField
        disabled={disabled}
        label={t("wishlist.noteLabel")}
        maxLength={500}
        multiline
        onChange={(note) => onChange({ ...text, note })}
        placeholder={t("wishlist.notePlaceholder")}
        value={text.note}
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({ fields: { gap: space.lg } }));
