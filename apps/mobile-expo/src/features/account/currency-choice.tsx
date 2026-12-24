import { HOUSEHOLD_CURRENCIES } from "@cellr/domain";
import { useLocales } from "expo-localization";
import { Chip, ChipGroup } from "../../ui/chip";

/**
 * A household's currency, as the web's household settings offer it (the domain's `HOUSEHOLD_CURRENCIES`, one radio
 * group of chips). A household that has another currency keeps it on the list.
 */
export function CurrencyChoice({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (currency: string) => void;
  disabled?: boolean;
}) {
  const codes = [...new Set([value, ...HOUSEHOLD_CURRENCIES])];
  return (
    <ChipGroup radio title={label}>
      {codes.map((code) => (
        <Chip
          disabled={disabled}
          key={code}
          label={code}
          onPress={() => onChange(code)}
          role="radio"
          selected={code === value}
        />
      ))}
    </ChipGroup>
  );
}

/** The currency of the iPhone's region ("SEK"), or null when it names none. */
export function useDeviceCurrency(): string | null {
  return useLocales()[0]?.currencyCode ?? null;
}
