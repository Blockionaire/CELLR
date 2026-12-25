import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  ScrollView,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useAnnounce } from "../../ui/announce";
import { Button } from "../../ui/button";
import { useReducedMotion } from "../../ui/motion";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space, spacing } from "../../ui/tokens";
import { DOT, dot, LAST, pageAt, PAGES, sceneScale } from "./scene";
import { along, IntroScene, type Follow } from "./scene-view";

/**
 * THE INTRODUCTION: three quick pages at the very first start, before sign-in (use-intro.ts decides when): your cellar
 * in your pocket, scan a label, know when to open it. One drawing lies behind the pages and goes along with the
 * finger (scene.ts); Skip is always there, and the last button leads to sign-in. `onDone` ends it for good.
 *
 * Under Reduce Motion the drawing does not follow: each page has it as it is at rest. VoiceOver finds the words of the
 * page that is shown only, hears the next page's when it comes, and can turn the pages with the button or on the dots.
 * At the largest text the words take the room they need, and the drawing gives way.
 */
export function IntroScreen({ onDone }: { onDone: () => void }) {
  const t = useTranslations("mobile.intro");
  const styles = useStyles();
  const reduced = useReducedMotion();
  const pager = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(0);
  const [turned, setTurned] = useState(false);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [heights, setHeights] = useState<readonly number[]>(PAGES.map(() => 0));

  const [swiped] = useState(() => new Animated.Value(0));
  const [still] = useState(() => new Animated.Value(0));
  const [onScroll] = useState(() =>
    Animated.event<NativeScrollEvent>([{ nativeEvent: { contentOffset: { x: swiped } } }], {
      useNativeDriver: true,
      listener: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        const next = pageAt(nativeEvent.contentOffset.x, nativeEvent.layoutMeasurement.width);
        setPage(next);
        if (next > 0) setTurned(true);
      },
    }),
  );
  const { width } = room;
  useEffect(() => still.setValue(page * width), [page, still, width]);

  const follow = useMemo<Follow>(() => {
    const at = reduced ? still : swiped;
    // before the first layout there is no width yet: any will do, the drawing is not there
    const points = width || 1;
    return (track, unit = 1) => along(at, track, unit, points);
  }, [reduced, still, swiped, width]);

  const goTo = (next: number) => {
    const to = Math.min(LAST, Math.max(0, next));
    pager.current?.scrollTo({ x: to * width, animated: !reduced });
  };
  const shown = PAGES[page]!;
  useAnnounce(turned ? `${t(`${shown}.title`)}. ${t(`${shown}.body`)}` : null);

  const measured = heights.every((height) => height > 0) && width > 0;
  const words = Math.max(...heights);
  const u = measured ? sceneScale(room, words) : 0;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.top}>
        <Button accessibilityHint={t("skipHint")} kind="quiet" label={t("skip")} onPress={onDone} />
      </View>

      <View
        onLayout={({ nativeEvent: { layout } }) =>
          setRoom({ width: layout.width, height: layout.height })
        }
        style={styles.pages}
      >
        {u > 0 ? (
          <View pointerEvents="none" style={[styles.scene, { bottom: words }]}>
            <IntroScene follow={follow} still={reduced} u={u} />
          </View>
        ) : null}
        <Animated.ScrollView
          decelerationRate="fast"
          horizontal
          onScroll={onScroll}
          pagingEnabled
          ref={pager}
          scrollEventThrottle={16}
          showsHorizontalScrollIndicator={false}
        >
          {(width > 0 ? PAGES : []).map((name, i) => (
            <View
              accessibilityElementsHidden={i !== page}
              importantForAccessibility={i === page ? "auto" : "no-hide-descendants"}
              key={name}
              style={{ width }}
            >
              {/* scrolls only when the largest text needs more than the page */}
              <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.page}>
                <View
                  onLayout={({ nativeEvent: { layout } }) =>
                    setHeights((old) => old.map((h, at) => (at === i ? layout.height : h)))
                  }
                  style={styles.words}
                >
                  <Text style={styles.center} variant="headline">
                    {t(`${name}.title`)}
                  </Text>
                  <Text style={[styles.center, styles.body]} tone="ink2">
                    {t(`${name}.body`)}
                  </Text>
                </View>
              </ScrollView>
            </View>
          ))}
        </Animated.ScrollView>
      </View>

      <View style={styles.bottom}>
        <View
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          accessibilityLabel={t("page", { page: page + 1, count: PAGES.length })}
          accessibilityRole="adjustable"
          accessible
          onAccessibilityAction={({ nativeEvent }) =>
            goTo(page + (nativeEvent.actionName === "increment" ? 1 : -1))
          }
          style={styles.dots}
        >
          {PAGES.map((name) => (
            <View key={name} style={styles.dot} />
          ))}
          <Animated.View
            style={[
              styles.dot,
              styles.dotNow,
              { transform: [{ translateX: follow(dot.x) }, { scaleX: follow(dot.stretch) }] },
            ]}
          />
        </View>
        <Button
          label={page === LAST ? t("signIn") : t("next")}
          onPress={page === LAST ? onDone : () => goTo(page + 1)}
        />
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  top: { flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: space.sm },
  pages: { flex: 1 },
  scene: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  page: { flexGrow: 1, justifyContent: "flex-end" },
  words: {
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: spacing.gutter,
    paddingVertical: space.lg,
  },
  center: { textAlign: "center" },
  body: { maxWidth: 340 },
  bottom: {
    gap: space.lg,
    paddingHorizontal: spacing.gutter,
    paddingTop: space.sm,
    paddingBottom: space.lg,
  },
  // 44 high for the finger that explores the screen with VoiceOver
  dots: {
    height: 44,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: DOT.gap,
  },
  dot: {
    width: DOT.size,
    height: DOT.size,
    borderRadius: DOT.size / 2,
    backgroundColor: colors.ink3,
    opacity: 0.4,
  },
  dotNow: {
    position: "absolute",
    left: 0,
    backgroundColor: colors.accentFg,
    opacity: 1,
  },
}));
