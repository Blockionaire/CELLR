import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";

/**
 * THE APP'S OWN SCREENS IN EXPO ROUTER'S OWN RULES, without drawing anything: the route tree is made from the files in
 * `src/app` and the order in their layouts, and every step is worked out by the router the app runs (its href parser,
 * `resolveNavigationDestination`, and its stack and tab routers). So where "back" ends is what the phone does, not what
 * we think it does. Its internal files are read by path: an update that moves them fails here, loudly.
 */
interface Route {
  key: string;
  name: string;
  params?: Record<string, unknown>;
  state?: State;
}
interface State {
  key: string;
  index: number;
  routes: Route[];
  routeNames: string[];
}
interface Node {
  route: string;
  type: string;
  contextKey: string;
  children: Node[];
}
type Action = { type: string; [key: string]: unknown };
interface Entry {
  type: string;
  reduce(state: State, action: Action): unknown;
  getStateForRouteFocus(state: State, key: string): State;
  shouldActionChangeFocus(action: Action): boolean;
}
type Href = string | { pathname: string; params?: Record<string, string> };

const APP = join(__dirname, "..", "app");
const require = createRequire(__filename);
const BUILD = join(dirname(require.resolve("expo-router/package.json")), "build");
const internal = (path: string) => require(join(BUILD, path));

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );

/** The names a layout's screens are declared with, in their order: the first tab is where "back" ends. */
const declared = (source: string): string[] =>
  [...source.matchAll(/<(?:Tabs|Stack)\.Screen[^>]*?\sname="([^"]+)"/gs)].map((m) => m[1]!);

let app: ReturnType<typeof readApp> | undefined;

/** The files, the route tree and the router's own functions: read once. */
function readApp() {
  const { getRoutes } = internal("getRoutes.js");
  const { getReactNavigationConfig } = internal("getReactNavigationConfig.js");
  const { getStateFromPath } = internal("fork/getStateFromPath.js");
  const { resolveHref } = internal("link/href.js");
  const { resolveNavigationDestination } = internal("global-state/resolveNavigationDestination.js");
  const { indexNavigationTree, reduceNavigationTree } = internal(
    "global-state/reduceNavigationTree.js",
  );
  const { createInitialState } = internal("react-navigation/core/createInitialState.js");
  const { ROOT_CHAIN, getChainFromRouteKey } = internal("react-navigation/routers/stateKeys.js");
  const { StackRouter } = internal("react-navigation/routers/StackRouter.js");
  const { TabRouter } = internal("react-navigation/routers/TabRouter.js");

  const sources = new Map(
    files(APP).map((file) => [
      `./${relative(APP, file).replaceAll("\\", "/")}`,
      readFileSync(file, "utf8").replaceAll("\r\n", "\n"),
    ]),
  );
  const context = Object.assign(() => ({ default: () => null }), {
    keys: () => [...sources.keys()],
    resolve: (id: string) => id,
    id: "app",
  });
  const root: Node = getRoutes(context, { skipGenerated: true, ignoreEntryPoints: true });
  const config = getReactNavigationConfig(root, true);

  const namesOf = (node: Node): string[] => {
    const all = node.children.map((child) => child.route);
    const first = declared(sources.get(node.contextKey) ?? "").filter((n) => all.includes(n));
    return [...first, ...all.filter((n) => !first.includes(n))];
  };
  const routers = new Map<Node, Entry>();
  const routerOf = (node: Node): Entry => {
    const known = routers.get(node);
    if (known) return known;
    const tabs = /<Tabs[\s>]/.test(sources.get(node.contextKey) ?? "");
    const router = tabs ? TabRouter({}) : StackRouter({});
    const entry: Entry = {
      type: router.type,
      reduce: (state, action) =>
        router.getStateForAction(state, action, {
          routeNames: state.routeNames,
          routeGetIdList: {},
        }),
      getStateForRouteFocus: (state, key) => router.getStateForRouteFocus(state, key),
      shouldActionChangeFocus: (action) => router.shouldActionChangeFocus(action),
    };
    routers.set(node, entry);
    return entry;
  };

  return {
    root,
    config,
    namesOf,
    routerOf,
    getStateFromPath,
    resolveHref,
    resolveNavigationDestination,
    indexNavigationTree,
    reduceNavigationTree,
    createInitialState,
    ROOT_CHAIN,
    getChainFromRouteKey,
  };
}

/**
 * The app opened by a link while it was closed: what the root stack holds after each of `guards`, the names of the
 * screens a moment of the start allows (`Stack.Protected` in app/_layout.tsx). The router keeps what is still allowed,
 * and takes the first allowed screen when nothing is. (The root layout names no anchor, which would be put under it.)
 */
export function coldStart(path: string, guards: readonly (readonly string[])[]): string[][] {
  const { root, config, namesOf, routerOf, getStateFromPath, createInitialState, ROOT_CHAIN } =
    (app ??= readApp());
  const target = getStateFromPath(path, config);
  const inApp: Pick<State, "routes"> =
    target.routes[0].name === "__root" ? target.routes[0].state : target;
  const routes = inApp.routes.map((route, i) => ({ ...route, key: `${route.name}-link-${i}` }));
  let state: State = {
    ...createInitialState({ routeNames: namesOf(root), parentChain: ROOT_CHAIN }),
    routes,
    index: routes.length - 1,
  };
  return guards.map((routeNames) => {
    state = (
      routerOf(root).reduce(state, { type: "ROUTE_NAMES_CHANGED", payload: { routeNames } }) as {
        state: State;
      }
    ).state;
    return state.routes.map((route) => route.name);
  });
}

/** The app as it opens, on Home. */
export function realRouter() {
  const {
    root,
    config,
    namesOf,
    routerOf,
    getStateFromPath,
    resolveHref,
    resolveNavigationDestination,
    indexNavigationTree,
    reduceNavigationTree,
    createInitialState,
    ROOT_CHAIN,
    getChainFromRouteKey,
  } = (app ??= readApp());

  /** What mounting does: every navigator has a state, with its screens in the order they are declared. */
  const mounted = (state: State, node: Node): State => ({
    ...state,
    routeNames: namesOf(node),
    routes: state.routes.map((route) => {
      const child = node.children.find((c) => c.route === route.name);
      if (!child || child.children.length === 0) return route;
      const own: State =
        route.state ??
        createInitialState({
          routeNames: namesOf(child),
          parentChain: getChainFromRouteKey(route.key),
        });
      return { ...route, state: mounted(own, child) };
    }),
  });
  const registryOf = (state: State, node: Node, into = new Map<string, Entry>()) => {
    into.set(state.key, routerOf(node));
    for (const route of state.routes) {
      const child = node.children.find((c) => c.route === route.name);
      if (route.state && child) registryOf(route.state, child, into);
    }
    return into;
  };

  let state = mounted(
    createInitialState({ routeNames: namesOf(root), parentChain: ROOT_CHAIN }) as State,
    root,
  );
  const run = (action: Action): boolean => {
    const tree = indexNavigationTree(state);
    const registry = registryOf(state, root);
    // as the router does: a plain action begins at the navigator that is on the screen
    let origin = tree.rootNode;
    for (;;) {
      const inner = origin.state.routes[origin.state.index]?.state;
      if (!inner) break;
      origin = tree.nodes.get(inner.key);
    }
    const result = reduceNavigationTree(action, registry, { origin, tree });
    if (result.handled) state = mounted(result.nextState as State, root);
    return result.handled as boolean;
  };
  const go = (type: string, href: Href) => {
    const target = getStateFromPath(resolveHref(href), config);
    const inApp = target?.routes[0]?.name === "__root" ? target.routes[0].state : target;
    if (!inApp) throw new Error(`no screen for ${JSON.stringify(href)}`);
    const action = resolveNavigationDestination({
      targetState: inApp,
      navigationState: state,
      routeNode: root,
      registry: registryOf(state, root),
      action: { type, payload: {} },
    });
    if (!action || !run(action)) throw new Error(`refused: ${type} ${JSON.stringify(href)}`);
  };
  const path = (from: State): string => {
    const route = from.routes[from.index]!;
    return route.state ? `${route.name}/${path(route.state)}` : route.name;
  };

  return {
    push: (href: Href) => go("PUSH", href),
    navigate: (href: Href) => go("NAVIGATE", href),
    replace: (href: Href) => go("REPLACE", href),
    dismissTo: (href: Href) => go("POP_TO", href),
    /** False when there is nothing to go back to. */
    back: () => run({ type: "GO_BACK" }),
    /** The screen that shows, as its file: "wine/[vintageId]", "(tabs)/places/[id]". */
    at: () => path(state),
    params: () => {
      let route = state.routes[state.index]!;
      while (route.state) route = route.state.routes[route.state.index]!;
      return route.params;
    },
    /** The root stack's pages themselves, as the router tells them apart. */
    routes: () => state.routes.map(({ key, name }) => ({ key, name })),
    /** What lies on top of what, over everything: more than one "(tabs)" is an app on top of an app. */
    stack: () => state.routes.map((route) => route.name),
  };
}
