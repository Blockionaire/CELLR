import type { VintageInsightView } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { CellarContext } from "./hooks";

/**
 * What each button under a wine's profile asks for: only the one that names a language has it written again in that
 * language, and after the consent the same is asked once more. The section is called as a function, with the native
 * pieces left as names; the ask itself is the real hook, up to the store it hands the tap to (insight-asks.ts).
 */
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useCallback: (f: unknown) => f,
  useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
}));
const words = (namespace?: string) =>
  createTranslator({
    locale: "en",
    messages: catalog.en,
    ...(namespace ? { namespace } : {}),
    onError: (error: IntlError) => {
      throw error;
    },
  } as Parameters<typeof createTranslator>[0]) as unknown as (key: string, v?: object) => string;
vi.mock("react-native", () => ({ View: "View", Pressable: "Pressable" }));
vi.mock("expo-web-browser", () => ({}));
vi.mock("use-intl", () => ({
  useLocale: () => "en",
  useTranslations: (namespace?: string) => words(namespace),
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("../../scan/scope", () => ({ scopeOf: () => ({}) }));
vi.mock("../../ui/button", () => ({ Button: "Button" }));
vi.mock("../../ui/loading", () => ({ Loading: "Loading" }));
vi.mock("../../ui/section", () => ({ Section: "Section" }));
vi.mock("../../ui/skeleton", () => ({ LoadingAs: "LoadingAs" }));
vi.mock("../../ui/states", () => ({ Notice: "Notice", StaleNote: "StaleNote" }));
vi.mock("../../ui/text", () => ({ Text: "Text", Eyebrow: "Eyebrow" }));
vi.mock("../../ui/theme", () => ({ makeStyles: () => () => ({}), useTheme: () => ({}) }));
vi.mock("../../ui/tokens", () => ({ MIN_TOUCH: 44, fonts: {}, radii: {}, space: {} }));
vi.mock("../consent/consent-panel", () => ({ ConsentPanel: "ConsentPanel" }));
vi.mock("../consent/hooks", () => ({ useWineConsent: () => ({}) }));
vi.mock("../places/hooks", () => ({ useText: () => words() }));
vi.mock("./parts", () => ({ Facts: "Facts", useErrorText: () => String }));
const { AskOutcome } = await import("./ai-ask");
const { WineProfile } = await import("./profile-section");

interface Node {
  type: unknown;
  props: Record<string, unknown>;
}
/** Every piece the section shows, in order, with what came of the ask drawn too. */
function shown(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(shown);
  if (typeof node !== "object" || node === null) return [];
  const { type, props } = node as Node;
  if (type === AskOutcome) return shown((type as (p: unknown) => unknown)(props));
  return [{ type, props }, ...shown(props["children"])];
}

const asks = {
  state: vi.fn(() => ({ step: "idle" })),
  subscribe: vi.fn(() => () => undefined),
  ask: vi.fn(() => Promise.resolve({ step: "idle" })),
  dismiss: vi.fn(),
};
const stored = (over: object) => ({
  output: { sources: [], evidence: null, confidence: "high", version: 1 },
  model: "m",
  generatedAt: "2026-12-01T10:00:00Z",
  ...over,
});
const draw = (insight: object | null) =>
  shown(
    WineProfile({
      context: {
        runtime: { insightAsks: asks },
        userId: "u1",
        householdId: "h1",
        writes: {},
      } as unknown as CellarContext,
      vintageId: "v1",
      insight: { data: { ready: true, insight } as unknown as VintageInsightView } as Parameters<
        typeof WineProfile
      >[0]["insight"],
    }),
  );
const buttons = (nodes: Node[]) => nodes.filter((n) => n.type === "Button");
const press = (node: Node | undefined) => (node!.props["onPress"] as (event: object) => void)({});
/** What the store was asked: the third argument of the tap. */
const askedFor = () => asks.ask.mock.calls.map((call: unknown[]) => call[2]);

describe("the buttons under a wine's profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    asks.state.mockReturnValue({ step: "idle" });
  });

  it("in another language: says so, and its one button asks for it in the person's", () => {
    const nodes = draw(stored({ language: "nl", rewriteIn: "en" }));
    expect(nodes.map((n) => n.props["children"])).toContain("Written in Dutch.");
    expect(buttons(nodes)).toHaveLength(1);
    expect(buttons(nodes)[0]!.props).toMatchObject({ needsConnection: true });
    press(buttons(nodes)[0]);
    expect(askedFor()).toEqual([{ rewriteIn: "en" }]);
  });

  it("when it cannot be written in theirs, it only says which language it is in", () => {
    const nodes = draw(stored({ language: "nl", rewriteIn: null }));
    expect(nodes.map((n) => n.props["children"])).toContain("Written in Dutch.");
    expect(buttons(nodes)).toEqual([]);
  });

  it("one that could not be kept says so, and any other does not", () => {
    const words = (insight: object) => draw(insight).map((n) => n.props["children"]);
    expect(words(stored({ language: "en", kept: false }))).toContain(catalog.en.insights.notKept);
    expect(words(stored({ language: "en" }))).not.toContain(catalog.en.insights.notKept);
  });

  it("every other button names no language, whatever the tap hands over", () => {
    press(buttons(draw(null))[0]);
    press(buttons(draw(stored({ language: "en" })))[0]);
    expect(askedFor()).toEqual([undefined, undefined]);
  });

  it("after the consent is given, what was asked for is asked again", () => {
    asks.state.mockReturnValue({ step: "consent" });
    const nodes = draw(stored({ language: "nl", rewriteIn: "en" }));
    const consent = nodes.find((n) => n.props["onAllowed"]);
    (consent!.props["onAllowed"] as () => void)();
    expect(askedFor()).toEqual(["again"]);
  });
});
