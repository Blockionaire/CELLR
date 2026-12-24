import { useState, type ReactElement, type ReactNode } from "react";
import {
  Animated,
  View,
  type HostInstance,
  type RefreshControlProps,
  type ScrollViewInstance,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useStage } from "../../ui/bottle";
import { Screen } from "../../ui/screen";
import { makeStyles } from "../../ui/theme";
import { useDragView, useLifted, type RackDrag } from "./drag";
import { SPOT } from "./drag-model";
import { FlatBottle } from "./spot-map";

const setLayer = (drag: RackDrag, view: HostInstance | null) => drag.setLayer(view);
const setPage = (drag: RackDrag, view: ScrollViewInstance | null) => drag.setPage(view);

/**
 * A page a bottle is dragged on: the usual screen, with the root the gesture handler needs, the scrolling a drag drives
 * at the edges (and holds still in between), and the lifted bottle over everything. `floating` lies over the page too:
 * what became of the last drop, wherever the page is scrolled to. It places itself.
 */
export function DragPage({
  children,
  drag,
  floating,
  refreshControl,
  still = false,
}: {
  children: ReactNode;
  drag: RackDrag;
  floating?: ReactNode;
  refreshControl: ReactElement<RefreshControlProps>;
  /** A finger is turning something on the page (the 3D view): the page does not scroll under it. */
  still?: boolean;
}) {
  const styles = useStyles();
  const held = useLifted(drag)?.held ?? false;
  const layer = useDragView(drag, setLayer);
  const page = useDragView(drag, setPage);
  return (
    <GestureHandlerRootView style={styles.fill}>
      <View collapsable={false} ref={layer} style={styles.fill}>
        <Screen
          edges={[]}
          refreshControl={refreshControl}
          scroller={{
            ref: page,
            onScroll: (e) => drag.pageScrolled(e.nativeEvent.contentOffset.y),
            onContentSizeChange: (width, height) => drag.pageSized(width, height),
            scrollEnabled: !held && !still,
            scrollEventThrottle: 1,
          }}
        >
          {children}
        </Screen>
        {floating}
        <LiftedBottle drag={drag} />
      </View>
    </GestureHandlerRootView>
  );
}

/** The bottle on the finger: the same round slot with the same bottle, a little bigger, with a shadow under it. */
function LiftedBottle({ drag }: { drag: RackDrag }) {
  const styles = useStyles();
  const lifted = useLifted(drag);
  const type = lifted?.bottle.type ?? "red";
  const stage = useStage(type);
  const [top] = useState(() => Animated.add(drag.y, drag.raise));
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        styles.lifted,
        lifted ? null : styles.none,
        { transform: [{ translateX: drag.x }, { translateY: top }, { scale: drag.grow }] },
      ]}
    >
      <View style={[styles.slot, { backgroundColor: stage }]}>
        <FlatBottle height={36} type={type} />
      </View>
    </Animated.View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  fill: { flex: 1 },
  // placed by its middle
  lifted: {
    position: "absolute",
    left: -SPOT / 2,
    top: -SPOT / 2,
    width: SPOT,
    height: SPOT,
    borderRadius: SPOT / 2,
    backgroundColor: colors.raised,
    boxShadow: "0 8px 18px rgba(0, 0, 0, 0.28)",
  },
  none: { opacity: 0 },
  slot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: SPOT / 2,
    borderWidth: 1,
    borderColor: colors.hairline,
    overflow: "hidden",
  },
}));
