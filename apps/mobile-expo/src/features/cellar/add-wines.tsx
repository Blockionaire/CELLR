import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Animated, View } from "react-native";
import { Icon } from "../../ui/icon";
import { ListRow } from "../../ui/list-row";
import { Press } from "../../ui/press";
import { Sheet } from "../../ui/sheet";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, shadows, spacing } from "../../ui/tokens";
import { useOffReason } from "../../ui/use-connection";
import { feel } from "../places/feel";
import { useText } from "../places/hooks";
import { ADD_ROOM, ADD_TOP, ADD_WAYS, AWAY, STRIP, stripFrom, type AddWay } from "./add-ways";

/** Over how many points of scrolling the strip comes in. */
const STRIP_OVER = 16;

/**
 * ADDING FROM THE CELLAR: the sheet with the ways to add (add-ways.ts), once around every view of the Cellar, so that it
 * stays when the page under it becomes another one (3D that falls back to the list, a cellar that turns out empty). The
 * page gets what opens it, for its plus (`UnderPlus`).
 */
export function WithAdd({ children }: { children: (openAdd: () => void) => ReactNode }) {
  const router = useRouter();
  const t = useText();
  const [open, setOpen] = useState(false);
  /** Where to go once the sheet is gone: iOS shows no scanner while a sheet is still on its way down. */
  const [next, setNext] = useState<AddWay["to"] | null>(null);
  const openAdd = () => {
    feel("land");
    setNext(null);
    setOpen(true);
  };
  const gone = () => {
    if (next) router.push(next);
    setNext(null);
  };
  return (
    <>
      {children(openAdd)}
      <Sheet onClose={() => setOpen(false)} onGone={gone} open={open} title={t("racks.addBottle")}>
        <View>
          {ADD_WAYS.map((way) => (
            <ListRow
              needsConnection
              icon={way.icon}
              key={way.to}
              onPress={() => {
                setNext(way.to);
                setOpen(false);
              }}
              subtitle={t(way.body)}
              title={t(way.title)}
            />
          ))}
        </View>
      </Sheet>
    </>
  );
}

/**
 * A page with the plus over it: one round button, the web's, at the top right of every view. It stays there while the
 * page scrolls, so it is always at hand. What scrolls up goes under a strip in the page's own colour with its title in
 * small, as in Apple's own apps, so that nothing to tap ever lies under the plus; the search bar, where the page has
 * one, pushes the strip out and takes its place. Inside the safe area.
 */
export function UnderPlus({
  children,
  onAdd,
  title,
  scrolled,
  header,
  search = null,
}: {
  children: ReactNode;
  onAdd: () => void;
  title: string;
  scrolled: Animated.Value;
  /** How high the page's title is; null until that is measured. */
  header: number | null;
  /** How far the page scrolls before its search sticks, if it has one. */
  search?: number | null;
}) {
  const styles = useStyles();
  const t = useText();
  const from = header === null ? null : stripFrom(header);
  return (
    <View style={styles.page}>
      {children}
      {from === null ? null : (
        <View pointerEvents="box-none" style={styles.top}>
          {/* moved onto the page, not only faded in: unseen it must not take the header's taps */}
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              transform: [
                {
                  translateX: scrolled.interpolate({
                    inputRange: [from, from + 1],
                    outputRange: [-AWAY, 0],
                    extrapolate: "clamp",
                  }),
                },
                {
                  translateY:
                    search === null
                      ? 0
                      : scrolled.interpolate({
                          inputRange: [search - STRIP, search],
                          outputRange: [0, -STRIP],
                          extrapolate: "clamp",
                        }),
                },
              ],
            }}
          >
            <Animated.View
              style={[
                styles.strip,
                {
                  opacity: scrolled.interpolate({
                    inputRange: [from, from + STRIP_OVER],
                    outputRange: [0, 1],
                    extrapolate: "clamp",
                  }),
                },
              ]}
            >
              <Text maxFontSizeMultiplier={1.4} numberOfLines={1} variant="title">
                {title}
              </Text>
            </Animated.View>
          </Animated.View>
        </View>
      )}
      <Plus label={t("racks.addBottle")} onPress={onAdd} />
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
  // cut off at its foot and its head: the strip leaves upwards, not over the clock
  top: { position: "absolute", top: 0, left: 0, right: 0, height: STRIP, overflow: "hidden" },
  strip: {
    height: STRIP,
    justifyContent: "center",
    paddingLeft: spacing.gutter,
    paddingRight: spacing.gutter + ADD_ROOM,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
    backgroundColor: colors.canvas,
  },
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
