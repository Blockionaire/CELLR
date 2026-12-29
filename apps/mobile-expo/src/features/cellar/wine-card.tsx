import { formatVintage, placeLine, type CellarItem } from "@cellr/domain";
import { memo } from "react";
import { Pressable, View } from "react-native";
import { useTranslations } from "use-intl";
import { useStarsNumber } from "../../i18n/stars";
import { Icon } from "../../ui/icon";
import { useLargeText } from "../../ui/large-text";
import { PRESSED_STILL } from "../../ui/motion";
import { Press } from "../../ui/press";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, radii, shadows, space, spacing } from "../../ui/tokens";
import type { PictureToken } from "./image-source";
import { placeLineOf } from "./list";
import { PhaseLabel } from "./parts";
import { WinePicture } from "./picture";
import { useWineFlight } from "./wine-flight";

/**
 * One wine of the cellar, in the web's two ways (apps/web/src/features/cellar/wine-card.tsx): a card of the grid, its
 * picture on the wine stage with how many and its rating on it, and under it who made it, the name in full, the year
 * and where it is from, how ready it is and where it lies; or a compact row with the same words. Either is one button
 * for VoiceOver that says all of it, and opens the wine's page; beside it, never inside it, the heart is a button of
 * its own (the web's FavoriteButton) that stars or un-stars the wine and does not open it.
 */

/**
 * A card's or row's props are plain values and one stable function each, so that a card is drawn again only when
 * its own wine changes: whether it is a favourite and whether that is being sent (favorite.ts, `heartOf`), the
 * cellar's one toggle (absent offline: the heart only shows a favourite then), and Reduce Motion, read once by the
 * screen.
 */
interface WineProps {
  item: CellarItem;
  locale: string;
  base: string;
  accessToken: PictureToken | null;
  onOpen: (vintageId: string) => void;
  favoriteOn: boolean;
  favoriteBusy: boolean;
  onToggleFavorite: ((wineId: string, next: boolean) => void) | undefined;
  reduced: boolean;
  /** What its bottles are worth together, written: only while the list is in that order. */
  worth: string | null;
}

/**
 * The heart, 44 points round: a toggle button with the wine's name and its state for VoiceOver, pressed in a little
 * (dimmed under Reduce Motion), filled in the accent when on. Without a way to change it, a favourite is only marked.
 */
function FavoriteHeart({
  item,
  on,
  busy,
  onToggle,
  reduced,
}: {
  item: CellarItem;
  on: boolean;
  busy: boolean;
  onToggle: ((wineId: string, next: boolean) => void) | undefined;
  reduced: boolean;
}) {
  const styles = useStyles();
  const t = useTranslations("favorite");
  if (!onToggle)
    return on ? (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.heart}
      >
        <Icon name="heart.fill" size={18} />
      </View>
    ) : null;
  return (
    <Pressable
      accessibilityLabel={t("label", { wine: `${item.producer} ${item.wineName}` })}
      accessibilityRole="togglebutton"
      accessibilityState={{ checked: on, busy }}
      disabled={busy}
      onPress={() => onToggle(item.wineId, !on)}
      style={({ pressed }) => [
        styles.heart,
        pressed ? (reduced ? styles.pressedStill : styles.heartPressed) : null,
      ]}
    >
      <Icon color={on ? "accentFg" : "ink2"} name={on ? "heart.fill" : "heart"} size={18} />
    </Pressable>
  );
}

/** "Wine fridge", "Wine fridge +1" or "No place yet": one short line, as the web's card. */
function usePlaces(item: CellarItem): string {
  const t = useTranslations("cellar");
  const { first, more } = placeLineOf(item);
  return `${first ?? t("noPlace")}${more > 0 ? ` +${more}` : ""}`;
}

/** Everything a card or row shows, in one sentence for VoiceOver. */
function useWineLabel(
  item: CellarItem,
  from: string | null,
  lies: string,
  worth: string | null,
): string {
  const t = useTranslations("cellar");
  const tDrink = useTranslations("drink");
  const tCellar = useTranslations("mobile.cellar");
  const tTasting = useTranslations("tasting");
  const number = useStarsNumber();
  return [
    `${item.wineName} ${formatVintage(item.year)}`,
    item.producer,
    from,
    t("bottlesLabel", { count: item.count }),
    worth,
    lies,
    item.drink.phase === "unknown" ? null : tDrink(`phase.${item.drink.phase}`),
    item.rating ? tTasting("rated", { stars: number.stars(item.rating.average) }) : null,
    item.favorite ? tCellar("favoriteMark") : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** What the list is ordered by, said on each wine: a sort nobody can check is a guess. */
function WorthLine({ worth }: { worth: string | null }) {
  return worth ? (
    <Text variant="small" weight="semibold">
      {worth}
    </Text>
  ) : null;
}

/**
 * The grid's card. `width` is the column's width in points; the picture is 4:5 of it, as on the web, and never
 * taller than `pictureHeight` (grid.ts: one column at the largest text sizes).
 */
export const WineCard = memo(function WineCard({
  item,
  locale,
  base,
  accessToken,
  onOpen,
  favoriteOn,
  favoriteBusy,
  onToggleFavorite,
  reduced,
  worth,
  width,
  pictureHeight,
}: WineProps & { width: number; pictureHeight: number }) {
  const styles = useStyles();
  const large = useLargeText();
  const lies = usePlaces(item);
  const from = item.region ?? placeLine(null, item.countryCode, locale);
  const label = useWineLabel(item, from, lies, worth);
  const number = useStarsNumber();
  const year = formatVintage(item.year);
  const height = pictureHeight;
  // its picture flies to the wine page's stage (wine-flight.tsx)
  const { ref: flightRef, style: inFlight, launch } = useWineFlight(item, base, accessToken);
  const picture = (
    <WinePicture
      accessToken={accessToken}
      base={base}
      bottle={Math.round(height * 0.8)}
      size="thumb"
      stage="wine"
      style={[styles.picture, { width, height }]}
      wine={item}
    />
  );
  return (
    <View style={[styles.card, { width }]}>
      <Press
        accessibilityLabel={label}
        accessibilityRole="button"
        onPress={() => {
          launch(picture);
          onOpen(item.vintageId);
        }}
        style={styles.cardBody}
      >
        <View style={styles.lift}>
          <View collapsable={false} ref={flightRef} style={inFlight}>
            {picture}
          </View>
          <View style={styles.badges}>
            <View style={styles.badge}>
              <Text variant="caption" weight="semibold">
                ×{item.count}
              </Text>
            </View>
            {item.rating ? (
              <View style={[styles.badge, styles.rating]}>
                <Icon color="accentFg" name="star.fill" size={12} />
                <Text variant="caption" weight="medium">
                  {number.stars(item.rating.average)}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
        <View style={styles.words}>
          <Eyebrow numberOfLines={large ? 0 : 2}>{item.producer}</Eyebrow>
          <Text numberOfLines={large ? 0 : 3} serif variant="title">
            {item.wineName}
          </Text>
          <Text style={styles.year} tone="ink2" variant="small">
            {from ? `${year} · ${from}` : year}
          </Text>
          <View style={styles.phase}>
            <PhaseLabel phase={item.drink.phase} />
          </View>
          <WorthLine worth={worth} />
          <Text numberOfLines={large ? 0 : 1} style={styles.year} tone="ink3" variant="caption">
            {lies}
          </Text>
        </View>
      </Press>
      {/* After the card's button, not inside it: its own VoiceOver element, and a tap on it never opens the wine. */}
      <View style={styles.heartOnPicture}>
        <FavoriteHeart
          busy={favoriteBusy}
          item={item}
          on={favoriteOn}
          onToggle={onToggleFavorite}
          reduced={reduced}
        />
      </View>
    </View>
  );
});

/** The list's row: the picture on the wine stage, the same words, and the heart and how many at the end. */
export const WineRow = memo(function WineRow({
  item,
  locale,
  base,
  accessToken,
  onOpen,
  favoriteOn,
  favoriteBusy,
  onToggleFavorite,
  reduced,
  worth,
}: WineProps) {
  const styles = useStyles();
  const large = useLargeText();
  const lies = usePlaces(item);
  const from = placeLine(item.region, item.countryCode, locale);
  const label = useWineLabel(item, from, lies, worth);
  const number = useStarsNumber();
  const year = formatVintage(item.year);
  const { ref: flightRef, style: inFlight, launch } = useWineFlight(item, base, accessToken);
  const picture = (
    <WinePicture
      accessToken={accessToken}
      base={base}
      bottle={80}
      size="thumb"
      stage="wine"
      style={styles.thumb}
      wine={item}
    />
  );
  const count = (
    <View style={styles.badge}>
      <Text variant="caption" weight="semibold">
        ×{item.count}
      </Text>
    </View>
  );
  return (
    <View style={styles.rowLine}>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        onPress={() => {
          launch(picture);
          onOpen(item.vintageId);
        }}
        style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
      >
        <View collapsable={false} ref={flightRef} style={inFlight}>
          {picture}
        </View>
        <View style={styles.rowText}>
          <Eyebrow numberOfLines={large ? 0 : 1}>{item.producer}</Eyebrow>
          <Text numberOfLines={large ? 0 : 2} serif variant="title">
            {item.wineName}
          </Text>
          {/* A long origin is cut short; the rating after it never is. */}
          <View style={[styles.originLine, large ? styles.wraps : null]}>
            <Text numberOfLines={large ? 0 : 1} style={styles.origin} tone="ink2" variant="small">
              {from ? `${year} · ${from}` : year}
            </Text>
            {item.rating ? (
              <Text style={styles.rowRating} tone="ink2" variant="small">
                ★ {number.stars(item.rating.average)}
              </Text>
            ) : null}
          </View>
          <View style={styles.rowMeta}>
            <Text numberOfLines={large ? 0 : 1} tone="ink3" variant="caption">
              {lies}
            </Text>
            <PhaseLabel phase={item.drink.phase} />
            {large ? count : null}
          </View>
          <WorthLine worth={worth} />
        </View>
        {large ? null : <View style={styles.rowEnd}>{count}</View>}
      </Pressable>
      <FavoriteHeart
        busy={favoriteBusy}
        item={item}
        on={favoriteOn}
        onToggle={onToggleFavorite}
        reduced={reduced}
      />
    </View>
  );
});

const useStyles = makeStyles(({ colors, scheme }) => ({
  card: { paddingBottom: space.lg },
  cardBody: { gap: space.md },
  // the web's active:scale-[0.97]; one Reduce Motion rule for card, heart and spot: dim instead
  pressedStill: PRESSED_STILL,
  // the web's shadow-raised: a lift on paper, none on noir
  lift: { borderRadius: 20, boxShadow: scheme === "dark" ? undefined : shadows.raised },
  picture: {
    borderRadius: 20,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  badges: {
    position: "absolute",
    left: 10,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    boxShadow: scheme === "dark" ? undefined : shadows.raised,
  },
  rating: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8 },
  // the web's FavoriteButton on the card: top right of the picture, a round 44 on the surface at 80 %
  heartOnPicture: { position: "absolute", top: space.xs, right: space.xs },
  heart: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface + "cc",
  },
  heartPressed: { transform: [{ scale: 0.9 }] },
  // the web's mt-0.5, mt-1, mt-1.5 and mt-1 between the lines
  words: { gap: space.xxs, paddingHorizontal: 2 },
  year: { marginTop: space.xxs },
  phase: { marginTop: space.xs },
  rowLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    // in from the screen's edges, which a swipe of the whole row comes from (swipe-favorite.tsx)
    marginHorizontal: spacing.gutter,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  row: {
    flex: 1,
    minHeight: 88,
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    paddingVertical: space.md,
  },
  rowPressed: { opacity: 0.7 },
  originLine: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  wraps: { flexWrap: "wrap" },
  origin: { flexShrink: 1 },
  rowRating: { flexShrink: 0, fontVariant: ["tabular-nums"] },
  thumb: {
    width: 72,
    height: 96,
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.hairline,
  },
  rowText: { flex: 1, gap: space.xxs },
  rowMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.md },
  rowEnd: { alignItems: "flex-end", gap: space.sm },
}));
