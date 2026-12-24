import { readFileSync } from "node:fs";
import path from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SubmitFeedbackSchema } from "@cellr/domain";
import { ApiError } from "@/lib/api";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { canReport, reportFeedback, reportKey, type ReportTarget } from "./report";
import { ReportButton, ReportSheet } from "./report-button";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const HOUSEHOLD = "33333333-3333-4333-8333-333333333333";
const tasting: ReportTarget = {
  kind: "tasting",
  id: "t-1",
  authorId: OTHER,
  householdId: HOUSEHOLD,
  refs: { vintage: "v-9", bottle: null },
};

function draw(node: ReactNode, locale: "en" | "nl" = "en") {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : nl} timeZone="UTC">
      <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe("who may report what", () => {
  it("only what somebody else added, never my own, nor when it is not known whose it is", () => {
    expect(canReport({ authorId: OTHER }, ME)).toBe(true);
    for (const authorId of [ME, null, undefined, ""])
      expect(canReport({ authorId }, ME)).toBe(false);
  });

  it("the button is drawn for those only", () => {
    expect(draw(<ReportButton userId={ME} target={tasting} />)).toContain(">Report<");
    expect(draw(<ReportButton userId={ME} target={tasting} />, "nl")).toContain(">Melden<");
    expect(draw(<ReportButton userId={ME} target={{ ...tasting, authorId: ME }} />)).toBe("");
    expect(draw(<ReportButton userId={ME} target={{ ...tasting, authorId: null }} />)).toBe("");
  });

  it("belongs to one item: another photo, kind or household starts afresh", () => {
    expect(reportKey(tasting)).toBe(reportKey({ ...tasting }));
    expect(reportKey({ ...tasting, id: "t-2" })).not.toBe(reportKey(tasting));
    expect(reportKey({ ...tasting, kind: "photo" })).not.toBe(reportKey(tasting));
    expect(reportKey({ ...tasting, householdId: null })).not.toBe(reportKey(tasting));
  });
});

describe("what a report sends", () => {
  it("feedback the endpoint takes as it is, with the kind and the ids only", () => {
    const sent = reportFeedback(tasting);
    expect(SubmitFeedbackSchema.safeParse(sent).success).toBe(true);
    expect(sent).toEqual({
      category: "other",
      location: "report: tasting",
      device: null,
      message: [
        "Content report from the website's Report action.",
        "kind: tasting",
        "id: t-1",
        `author: ${OTHER}`,
        `household: ${HOUSEHOLD}`,
        "vintage: v-9",
      ].join("\n"),
    });
  });

  it("never text: a value that is not a plain id is left out", () => {
    const { message } = reportFeedback({
      ...tasting,
      refs: { note: "a few words someone wrote", vintage: "v-1" },
    });
    expect(message).not.toContain("words");
    expect(message).toContain("vintage: v-1");
  });

  // When the reported person deletes their account, the database finds these reports by their form (migration 0088).
  it("in the form the database recognises, with the person it is about", () => {
    const sql = readFileSync(
      path.resolve(
        import.meta.dirname,
        "../../../../../supabase/migrations/20270107000088_deleted_people_in_feedback_reports.sql",
      ),
      "utf8",
    );
    const form = new RegExp(
      /'(\^Content report from [^\n]*)'\) m\n/.exec(sql)![1]!.replaceAll("''", "'"),
    );
    for (const kind of ["tasting", "photo"] as const)
      for (const refs of [{}, tasting.refs!]) {
        const sent = reportFeedback({ ...tasting, kind, refs });
        const found = form.exec(sent.message);
        expect([found?.[1], found?.[2]]).toEqual([kind, OTHER]);
        expect(sent).toMatchObject({
          category: "other",
          device: null,
          location: `report: ${kind}`,
        });
      }
  });
});

describe("the question, and what came of it", () => {
  const sheet = (over: Partial<Parameters<typeof ReportSheet>[0]>, locale?: "nl") =>
    draw(
      <ReportSheet
        kind="photo"
        sent={false}
        sending={false}
        error={null}
        onSend={() => undefined}
        onClose={() => undefined}
        {...over}
      />,
      locale,
    );

  it("asks first, and says what is sent", () => {
    const html = sheet({});
    expect(html).toContain("Report this photo?");
    expect(html).toContain("not its words or picture");
    expect(html).not.toContain('role="alert"');
    expect(sheet({ kind: "tasting" }, "nl")).toContain("Deze proefnotitie melden?");
  });

  it("on its way: it cannot be closed or cancelled, so a failure is always seen", () => {
    const disabled = (html: string) =>
      [...html.matchAll(/<button[^>]*?\sdisabled=""[^>]*>/g)].map(([tag]) => tag);
    const html = sheet({ sending: true });
    expect(html.match(/<button/g)).toHaveLength(3); // close, send, cancel
    expect(disabled(html)).toHaveLength(3);
    expect(html).toMatch(
      /<button[^>]*aria-label="Close"[^>]*disabled=""|<button[^>]*disabled=""[^>]*aria-label="Close"/,
    );
    // before, and after a failure, all three work
    expect(disabled(sheet({}))).toHaveLength(0);
    expect(disabled(sheet({ error: new ApiError("NETWORK", "", true) }))).toHaveLength(0);
  });

  it("sent: says so, and what the person can do themselves", () => {
    const html = sheet({ sent: true });
    expect(html).toContain("Your report was received.");
    expect(html).toContain("an owner can remove a member");
    expect(html).not.toContain('data-testid="report-send"');
  });

  it("not sent: it may have arrived, and can be sent again; the hourly limit is said as that", () => {
    const lost = sheet({ error: new ApiError("NETWORK", "", true) });
    expect(lost).toContain("It may not have arrived.");
    expect(lost).toContain('data-testid="report-send"');
    const limited = sheet({ error: new ApiError("RATE_LIMITED", "", true) });
    expect(limited).toContain("Report not sent");
    expect(limited).not.toContain("It may not have arrived.");
  });
});
