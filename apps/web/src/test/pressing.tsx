import type { ComponentType, ReactNode } from "react";

/**
 * PRESSING A BUTTON WITHOUT A BROWSER. The website's tests draw a component once, as HTML (`renderToStaticMarkup`), and
 * there is no DOM to click in. This keeps the state of ONE component between drawings and hands out what its buttons
 * and fields do, found by what is really drawn: the words on the button, the label of the field. So a test presses what
 * a person sees and reads the page as it is after that. No effects run, and only the tested component keeps its state:
 * what the parts inside it remember starts again at every drawing.
 *
 *   vi.mock("react", async (real) => (await import("@/test/pressing")).keepingState(await real()));
 *   vi.mock("@/ui/button", async (real) => (await import("@/test/pressing")).pressableButton(await real()));
 *   vi.mock("@/ui/field", async (real) => (await import("@/test/pressing")).typableField(await real()));
 */
const kept: { state: unknown[]; at: number | null } = { state: [], at: null };
const doing: ((event: unknown) => unknown)[] = [];
const keys = new Map<number, (event: unknown) => unknown>();

export const keepingState = (react: typeof import("react")) => ({
  ...react,
  useState: (start: unknown) => {
    if (kept.at === null) return react.useState(start);
    const { state } = kept;
    const at = kept.at++;
    if (at === state.length) state.push(typeof start === "function" ? start() : start);
    const set = (next: unknown) => {
      state[at] = typeof next === "function" ? next(state[at]) : next;
    };
    return [state[at], set];
  },
});

type Props = Record<string, unknown>;
const marked = (part: unknown, event: "onClick" | "onChange") => {
  const Part = part as ComponentType<Props>;
  return function Marked(props: Props) {
    const act = props[event] as ((event: unknown) => unknown) | undefined;
    const n = doing.push(act ?? (() => undefined)) - 1;
    if (props["onKeyDown"]) keys.set(n, props["onKeyDown"] as (event: unknown) => unknown);
    return <Part {...props} data-does={n} />;
  };
};
export const pressableButton = (real: typeof import("@/ui/button")) => ({
  ...real,
  Button: marked(real.Button, "onClick"),
});
export const typableField = (real: typeof import("@/ui/field")) => ({
  ...real,
  Field: marked(real.Field, "onChange"),
});

export const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** The page of one component. `view` calls it as a function (`() => ScanReview(props)`), so that its state is kept. */
export function livePage(draw: (node: ReactNode) => string, view: () => ReactNode) {
  const state: unknown[] = [];
  let html = "";
  function Page() {
    kept.state = state;
    kept.at = 0;
    try {
      return view();
    } finally {
      kept.at = null;
    }
  }
  const again = () => {
    doing.length = 0;
    keys.clear();
    html = draw(<Page />);
  };
  const button = (words: string) =>
    [...html.matchAll(/(<button\b[^>]*>)([\s\S]*?)<\/button>/g)].find(
      ([, , inside]) => textOf(inside!) === words,
    )?.[1];
  const act = async (tag: string | undefined, what: string, event: unknown) => {
    const n = tag?.match(/data-does="(\d+)"/)?.[1];
    if (n === undefined) throw new Error(`Not on the page: ${what}`);
    if (/\sdisabled=""/.test(tag!)) throw new Error(`Cannot be used now: ${what}`);
    await doing[Number(n)]!(event);
    again();
  };
  again();
  return {
    html: () => html,
    text: () => textOf(html),
    /** What a field holds. */
    value: (label: string) => textOf(fieldOf(html, label)?.match(/\svalue="([^"]*)"/)?.[1] ?? ""),
    press: (words: string) => act(button(words), words, { preventDefault: () => undefined }),
    /** Enter still held down on a button: a browser presses it again, unless the button stops that. */
    holdEnter: async (words: string) => {
      const tag = button(words);
      let stopped = false;
      const preventDefault = () => void (stopped = true);
      keys.get(Number(tag?.match(/data-does="(\d+)"/)?.[1]))?.({
        key: "Enter",
        repeat: true,
        preventDefault,
      });
      if (!stopped) await act(tag, words, { preventDefault });
    },
    type: (label: string, value: string) => act(fieldOf(html, label), label, { target: { value } }),
  };
}

const fieldOf = (html: string, label: string) => {
  const id = [...html.matchAll(/<label for="([^"]*)"[^>]*>([\s\S]*?)<\/label>/g)].find(
    ([, , inside]) => textOf(inside!) === label,
  )?.[1];
  return id === undefined
    ? undefined
    : [...html.matchAll(/<input\b[^>]*>/g)]
        .map(([tag]) => tag)
        .find((t) => t.includes(`id="${id}"`));
};
