/**
 * What the provider's raw answer says about its web calls, kept beside each answer of the paid test: the documentation
 * does not say what a page that would not open looks like, so the test writes down what came back. No key (it is only in
 * the request's headers), and nothing about a person: the questions are about the wines in `wines.ts`.
 */
export interface Trace {
  /** Of the whole answer: "completed", or "incomplete" with the reason. */
  status: string | null;
  incomplete: string | null;
  calls: Array<{
    status: string | null;
    type: string | null;
    /** The page the model asked to open or look through. */
    url: string | null;
    /** The pages a search found, and how much text came back per page (never the text itself). */
    sources: string[];
    results: Array<{ url: string | null; characters: number }>;
  }>;
  /** Pages cited under the answer. */
  cited: string[];
}

type Raw = Record<string, unknown>;
const list = (value: unknown): Raw[] =>
  Array.isArray(value) ? value.filter((v): v is Raw => typeof v === "object" && v !== null) : [];
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const urls = (value: unknown): string[] => list(value).flatMap((v) => text(v.url) ?? []);

export function traceOf(body: unknown): Trace {
  const answer = (body ?? {}) as Raw;
  const output = list(answer.output);
  return {
    status: text(answer.status),
    incomplete: text((answer.incomplete_details as Raw | null | undefined)?.reason),
    calls: output
      .filter((o) => o.type === "web_search_call")
      .map((o) => {
        const action = (o.action ?? {}) as Raw;
        return {
          status: text(o.status),
          type: text(action.type),
          url: text(action.url),
          sources: urls(action.sources),
          results: list(o.results).map((r) => ({
            url: text(r.url),
            characters: (text(r.snippet) ?? text(r.text) ?? "").length,
          })),
        };
      }),
    cited: output
      .filter((o) => o.type === "message")
      .flatMap((o) => list(o.content))
      .flatMap((c) => urls(c.annotations)),
  };
}

/**
 * A `fetch` that remembers what the last answer said. The request is the app's own, apart from also asking for the
 * results of each web call (`web_search_call.results`): what comes back with the answer, not what the model does.
 */
export function tracing(fetcher: typeof fetch): {
  fetcher: typeof fetch;
  last: () => Trace | null;
  /** The HTTP status of the last answer; null when none came. */
  status: () => number | null;
} {
  let last: Trace | null = null;
  let status: number | null = null;
  return {
    last: () => last,
    status: () => status,
    fetcher: async (input, init) => {
      last = null;
      status = null;
      const body = JSON.parse(String(init?.body)) as Raw & { include?: string[] };
      const include = [...(body.include ?? []), "web_search_call.results"];
      const response = await fetcher(input, {
        ...init,
        body: JSON.stringify({ ...body, include }),
      });
      status = response.status;
      if (response.ok)
        last = await response
          .clone()
          .json()
          .then(traceOf, () => null);
      return response;
    },
  };
}
