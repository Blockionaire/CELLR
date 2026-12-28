import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import { CatalogNote, type ContributionView } from "./catalog-note";

const words = en.profile.catalog;

/** What the note says when the choice reads like this; an error stands for a read that failed. */
function said(by: "scan" | "hand", answer?: ContributionView | Error): string {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  const key = ["catalog-contribution"];
  if (answer instanceof Error)
    client.getQueryCache().build(client, { queryKey: key }).setState({
      status: "error",
      error: answer,
      fetchStatus: "idle",
    });
  else if (answer) client.setQueryData(key, answer);
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <QueryClientProvider client={client}>
        <CatalogNote by={by} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  ).replace(/&#x27;/g, "'");
}

describe("the note that an added wine may help the shared list", () => {
  const helping: ContributionView = { mode: "opt_out", contribute: null, active: true };

  it("stands at a scan and at adding by hand, each in its own words", () => {
    expect(said("scan", helping)).toContain(words.scanNote);
    expect(said("hand", helping)).toContain(words.addNote);
  });

  it("is not there for who said no, while nothing is collected, or before the answer is in", () => {
    expect(said("hand", { ...helping, contribute: false, active: false })).toBe("");
    expect(said("hand", { mode: "off", contribute: null, active: false })).toBe("");
    expect(said("hand")).toBe("");
  });

  it("says so when the choice could not be read", () => {
    for (const by of ["scan", "hand"] as const)
      expect(said(by, new Error("no answer"))).toContain(words.unknownNote);
  });
});
