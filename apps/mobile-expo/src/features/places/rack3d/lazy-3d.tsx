import { Component, lazy, Suspense, useEffect, type ReactNode } from "react";
import { Loading } from "../../../ui/loading";
import type { Rack3DProps } from "./rack-3d-view";

/**
 * The 3D view's door. three.js and the GL view are only read when the person first chooses 3D on the Cellar screen:
 * Metro keeps them in the app, but nothing of them runs while the app starts. Anything that goes wrong on the way in,
 * the module that will not load or a render that throws, comes out as `onFailed`, as does a frame that throws later
 * (rack-3d-view.tsx): the Cellar screen shows the list again and says so in one sentence (cellar-screen.tsx).
 */
const Rack3DView = lazy(() => import("./rack-3d-view"));

export function Rack3D(props: Rack3DProps & { loading: string }) {
  const { loading, ...rest } = props;
  return (
    <Failsafe onFailed={props.onFailed}>
      <Suspense fallback={<Loading label={loading} shape="rack" />}>
        <Rack3DView {...rest} />
      </Suspense>
    </Failsafe>
  );
}

class Failsafe extends Component<
  { children: ReactNode; onFailed: () => void },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <Failed onFailed={this.props.onFailed} /> : this.props.children;
  }
}

/** Says it once, after the render: the screen then goes back to the map. */
function Failed({ onFailed }: { onFailed: () => void }) {
  useEffect(() => onFailed(), [onFailed]);
  return null;
}
