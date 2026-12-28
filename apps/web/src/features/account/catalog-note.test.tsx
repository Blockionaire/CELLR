import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import { ToastProvider } from "@/ui/toast";
import { CatalogNote, type ContributionView } from "./catalog-note";
import { CatalogSection } from "./catalog-section";

const words = en.profile.catalog;

type Answer = ContributionView | "failed" | "failed, trying again";

/** What the note, or Profile's part, says when the choice reads like this. */
function said(where: "scan" | "hand" | "profile", answer?: Answer): string {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  const key = ["catalog-contribution"];
  if (typeof answer === "string") {
    const again = answer === "failed, trying again"; // the library forgets the error while it asks again
    client
      .getQueryCache()
      .build(client, { queryKey: key })
      .setState({
        status: again ? "pending" : "error",
        error: again ? null : new Error("no answer"),
        errorUpdateCount: 1,
        fetchStatus: again ? "fetching" : "idle",
      });
  } else if (answer) client.setQueryData(key, answer);
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <QueryClientProvider client={client}>
        <ToastProvider>
          {where === "profile" ? <CatalogSection /> : <CatalogNote by={where} />}
        </ToastProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
    .replace(/<div popover.*$/, "") // the empty place for toasts
    .replace(/&#x27;/g, "'");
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
      for (const answer of ["failed", "failed, trying again"] as const)
        expect(said(by, answer)).toContain(words.unknownNote);
  });
});

describe("Profile's part about the shared list", () => {
  it("offers to try again when the choice could not be read, also while it is being tried", () => {
    for (const answer of ["failed", "failed, trying again"] as const) {
      const part = said("profile", answer);
      expect(part).toContain(words.title);
      expect(part).toContain(words.loadFailed);
      expect(part).toContain(en.common.retry);
      for (const guess of [words.isOn, words.isOff, words.turnOn, words.turnOff])
        expect(part).not.toContain(`>${guess}<`);
    }
  });

  it("says what the choice is once read, and is not there before that or while nothing is collected", () => {
    const helping: ContributionView = { mode: "opt_out", contribute: null, active: true };
    expect(said("profile", helping)).toContain(`>${words.isOn}<`);
    expect(said("profile", { ...helping, active: false })).toContain(`>${words.isOff}<`);
    expect(said("profile", helping)).not.toContain(words.loadFailed);
    expect(said("profile")).toBe("");
    expect(said("profile", { ...helping, mode: "off", active: false })).toBe("");
  });
});
