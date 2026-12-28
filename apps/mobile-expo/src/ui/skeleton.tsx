import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, View, type DimensionValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { SHAPES, shapeFor } from "./bottle-shapes";
import { useReducedMotion } from "./motion";
import { makeStyles, useTheme } from "./theme";
import { durations, radii, space, spacing } from "./tokens";

/**
 * A part of a page that is coming, drawn in soft blocks where it will stand, so the page does not jump when it
 * arrives: the web's skeletons (apps/web/src/ui/skeletons.tsx). A whole page has the glass (ui/filling-glass.tsx).
 *
 * - `wine`      one wine's page, the only whole one: the bottle on its stage, where the card's picture lands
 * - `list`      rows with a picture
 * - `rack`      a place: what is in it, and its spots
 * - `page`      words and a card
 * - `lines`     a part of a page or a sheet: a few lines
 */
export type SkeletonShape = "wine" | "list" | "rack" | "page" | "lines";

const Coming = createContext<SkeletonShape | null>(null);

/** The shape of what is coming in here, for a `Loading` that does not name one: a sheet's lines, a wine's page. */
export function LoadingAs({ shape, children }: { shape: SkeletonShape; children: ReactNode }) {
  return <Coming.Provider value={shape}>{children}</Coming.Provider>;
}

export const useComingShape = (): SkeletonShape | null => useContext(Coming);

/** An answer that is there at once shows no blocks at all: they wait this long, then fade in. */
const APPEARS_AFTER = 120;
/** The web's pulse: down to half and back in two seconds. */
const PULSE = 1000;

/**
 * The blocks of `shape`, breathing together until the page takes their place; without `breathes` (their page is not in
 * view) they stand still. Decoration: ui/loading.tsx names them.
 */
export function Skeleton({ shape, breathes }: { shape: SkeletonShape; breathes: boolean }) {
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!breathes) return;
    const to = (toValue: number, duration: number, delay = 0) =>
      Animated.timing(shown, {
        toValue,
        duration,
        delay,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      });
    const pulse = Animated.loop(Animated.sequence([to(0.5, PULSE), to(1, PULSE)]));
    const appear = to(1, reduced ? 0 : durations.base, APPEARS_AFTER);
    appear.start(({ finished }) => {
      if (finished && !reduced) pulse.start();
    });
    return () => {
      appear.stop();
      pulse.stop();
    };
  }, [shown, reduced, breathes]);
  return <Animated.View style={{ opacity: shown }}>{DRAWN[shape]()}</Animated.View>;
}

/** One block. `top` is the room above it within its group. */
function Block({
  width = "100%",
  height,
  aspect,
  radius = "bar",
  top,
}: {
  width?: DimensionValue;
  height?: number;
  aspect?: number;
  radius?: "bar" | "tile" | "card" | "pill";
  top?: number;
}) {
  const styles = useStyles();
  return (
    <View
      style={[styles.block, styles[radius], { width, height, aspectRatio: aspect, marginTop: top }]}
    />
  );
}

const times = (count: number, draw: () => ReactNode) =>
  Array.from({ length: count }, (_, i) => <Repeat key={i}>{draw()}</Repeat>);
const Repeat = ({ children }: { children: ReactNode }) => children;

function Group({
  gap,
  inset = false,
  children,
}: {
  gap: number;
  inset?: boolean;
  children: ReactNode;
}) {
  return <View style={{ gap, paddingHorizontal: inset ? spacing.gutter : 0 }}>{children}</View>;
}

const Row = ({ gap = space.md, children }: { gap?: number; children: ReactNode }) => (
  <View style={{ flexDirection: "row", alignItems: "center", gap }}>{children}</View>
);

const Fill = ({ children }: { children: ReactNode }) => <View style={{ flex: 1 }}>{children}</View>;

const wineRow = () => (
  <Row>
    <Block height={56} radius="tile" width={56} />
    <Fill>
      <Block height={12} width="25%" />
      <Block height={20} top={space.sm} width="75%" />
    </Fill>
    <Block height={16} width={32} />
  </Row>
);

/** Where the bottle will stand: its outline, not a box. */
function BottleBlock({ height }: { height: number }) {
  const { colors } = useTheme();
  return (
    <Svg height={height} viewBox="0 0 100 320" width={(height * 100) / 320}>
      <Path d={SHAPES[shapeFor("red")].body} fill={colors.raised} />
    </Svg>
  );
}

function Wine() {
  const top = useSafeAreaInsets().top;
  return (
    <Group gap={space.xl} inset>
      <View style={{ alignItems: "center", paddingTop: top + space.lg }}>
        <BottleBlock height={300} />
        <Block height={12} top={space.xl} width={96} />
        <Block height={36} radius="pill" top={space.md} width="75%" />
        <Block height={20} top={space.md} width="50%" />
      </View>
      <Row>
        <Fill>
          <Block height={80} radius="tile" />
        </Fill>
        <Fill>
          <Block height={80} radius="tile" />
        </Fill>
      </Row>
    </Group>
  );
}

const lines = () => (
  <Group gap={space.sm + space.xxs}>
    <Block height={16} width="92%" />
    <Block height={16} width="80%" />
    <Block height={16} width="55%" />
  </Group>
);

const DRAWN: Record<SkeletonShape, () => ReactNode> = {
  wine: () => <Wine />,
  list: () => <Group gap={space.lg}>{times(6, wineRow)}</Group>,
  rack: () => (
    <Group gap={space.lg}>
      <Block height={20} width="50%" />
      <Block height={40} radius="pill" />
      <Block aspect={4 / 5} radius="card" />
    </Group>
  ),
  page: () => (
    <Group gap={space.xl}>
      {lines()}
      <Block height={192} radius="card" />
    </Group>
  ),
  lines,
};

const useStyles = makeStyles(({ colors }) => ({
  block: { backgroundColor: colors.raised, borderCurve: "continuous" },
  bar: { borderRadius: radii.chip },
  tile: { borderRadius: radii.tile },
  card: { borderRadius: radii.card },
  pill: { borderRadius: radii.pill },
}));
