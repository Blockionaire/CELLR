import { useRouter } from "expo-router";
import { useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { Icon } from "../../ui/icon";
import { ListRow } from "../../ui/list-row";
import { Press } from "../../ui/press";
import { Sheet } from "../../ui/sheet";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, shadows, spacing } from "../../ui/tokens";
import { useOffReason } from "../../ui/use-connection";
import { feel } from "../places/feel";
import { useText } from "../places/hooks";
import { ADD_TOP, ADD_WAYS, type AddWay } from "./add-ways";

/**
 * ADDING FROM THE CELLAR: one round plus, the web's, at the top right of every view of the Cellar. It stands over the
 * page and stays there while the page scrolls under it, so it is always at hand, and there is never a second one. It
 * opens a sheet with the ways to add (add-ways.ts). Around the page itself, inside the safe area.
 */
export function WithAdd({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const router = useRouter();
  const t = useText();
  const [open, setOpen] = useState(false);
  /** Where to go once the sheet is gone: iOS shows no scanner while a sheet is still on its way down. */
  const next = useRef<AddWay["to"] | null>(null);
  const gone = () => {
    const to = next.current;
    next.current = null;
    if (to) router.push(to);
  };
  return (
    <View style={styles.page}>
      {children}
      <Plus
        label={t("racks.addBottle")}
        onPress={() => {
          feel("land");
          next.current = null;
          setOpen(true);
        }}
      />
      <Sheet onClose={() => setOpen(false)} onGone={gone} open={open} title={t("racks.addBottle")}>
        <View>
          {ADD_WAYS.map((way) => (
            <ListRow
              needsConnection
              icon={way.icon}
              key={way.to}
              onPress={() => {
                next.current = way.to;
                setOpen(false);
              }}
              subtitle={t(way.body)}
              title={t(way.title)}
            />
          ))}
        </View>
      </Sheet>
    </View>
  );
}

/** In the accent, as the web's. Held down at the largest text sizes, iOS shows its name large, as for a tab. */
function Plus({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  const reason = useOffReason(true);
  const off = reason !== null;
  return (
    <View pointerEvents="box-none" style={styles.at}>
      <Press
        accessibilityLabel={off ? `${label}, ${reason}` : label}
        accessibilityLargeContentTitle={label}
        accessibilityRole="button"
        accessibilityShowsLargeContentViewer
        accessibilityState={{ disabled: off }}
        disabled={off}
        onPress={onPress}
        // the web's active:scale-[0.94]
        scale={0.94}
        style={[styles.plus, off ? styles.off : null]}
      >
        <Icon color={off ? "ink3" : "accentInk"} name="plus" size={20} weight="medium" />
      </Press>
    </View>
  );
}

const useStyles = makeStyles(({ colors, scheme }) => ({
  page: { flex: 1 },
  at: { position: "absolute", top: ADD_TOP, right: spacing.gutter },
  plus: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: MIN_TOUCH / 2,
    backgroundColor: colors.accent,
    boxShadow: scheme === "dark" ? shadows.glow : shadows.raised,
  },
  // flat, as every button that waits for a connection (ui/button.tsx); the offline line says why
  off: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.hairline,
    boxShadow: undefined,
  },
}));
