import { SubmitFeedbackSchema } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ApiClient } from "../../api/client";
import { canReport, reportFeedback, reportKey, sendReport } from "./report";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const HOUSEHOLD = "33333333-3333-4333-8333-333333333333";

describe("who may report what", () => {
  it("offers Report on someone else's item, never on my own", () => {
    expect(canReport({ authorId: OTHER }, ME)).toBe(true);
    expect(canReport({ authorId: ME }, ME)).toBe(false);
  });

  it("offers nothing when the author is not known: it could be my own", () => {
    expect(canReport({ authorId: null }, ME)).toBe(false);
    expect(canReport({ authorId: undefined }, ME)).toBe(false);
    expect(canReport({ authorId: "" }, ME)).toBe(false);
  });
});

describe("a Report button belongs to one item", () => {
  const photo = { kind: "photo" as const, id: "photo-1", householdId: HOUSEHOLD };

  it("is the same item only for the same household, kind and id", () => {
    expect(reportKey(photo)).toBe(reportKey({ ...photo }));
    // a replaced photo on the same wine's page
    expect(reportKey({ ...photo, id: "photo-2" })).not.toBe(reportKey(photo));
    // the same id in another household, or as another kind of item
    expect(reportKey({ ...photo, householdId: "other-household" })).not.toBe(reportKey(photo));
    expect(reportKey({ ...photo, kind: "tasting" })).not.toBe(reportKey(photo));
    expect(reportKey({ ...photo, householdId: null })).not.toBe(reportKey(photo));
  });

  it("cannot be made to collide by an id that contains the separator", () => {
    expect(reportKey({ kind: "photo", id: "a|b", householdId: "h" })).not.toBe(
      reportKey({ kind: "photo", id: "b", householdId: "h|a" }),
    );
  });

  // Screens are not rendered here (vitest.config.mts): this holds the button to its key, so "Reported" is never
  // carried over to another item that the same screen shows in its place.
  it("keys its state by that item", () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "report-button.tsx"),
      "utf8",
    );
    expect(source).toContain("<ReportAction key={reportKey(props.target)} {...props} />");
    expect(source.match(/useState/g)?.length).toBe(2); // the import, and the one state of ReportAction
    expect(source.indexOf("useState<")).toBeGreaterThan(source.indexOf("function ReportAction"));
  });
});

describe("what a report sends", () => {
  const sent = reportFeedback({
    kind: "tasting",
    id: "t-1",
    authorId: OTHER,
    householdId: HOUSEHOLD,
    refs: { vintage: "v-9", bottle: null },
  });

  it("goes through the feedback endpoint as it is, with the kind and the ids only", () => {
    expect(SubmitFeedbackSchema.safeParse(sent).success).toBe(true);
    expect(sent).toEqual({
      category: "other",
      location: "report: tasting",
      device: null,
      message: [
        "Content report from the app's Report action.",
        "kind: tasting",
        "id: t-1",
        `author: ${OTHER}`,
        `household: ${HOUSEHOLD}`,
        "vintage: v-9",
      ].join("\n"),
    });
  });

  it("never carries text: a value that is not a plain id is left out", () => {
    const report = reportFeedback({
      kind: "photo",
      id: "p-1",
      authorId: OTHER,
      refs: { note: "a few words someone wrote", "bad key": "x", vintage: "v-1" },
    });
    expect(report.message).not.toContain("words");
    expect(report.message).not.toContain("bad key");
    expect(report.message).toContain("vintage: v-1");
  });
});

describe("sending a report", () => {
  const target = { kind: "photo" as const, id: "p-1", authorId: OTHER, householdId: HOUSEHOLD };

  it("posts it to the feedback endpoint and says it was sent", async () => {
    const calls: [string, unknown][] = [];
    const api = {
      post: async (path: string, body: unknown) => {
        calls.push([path, body]);
        return { ok: true };
      },
    } as unknown as ApiClient;
    expect(await sendReport(api, target)).toBe("sent");
    expect(calls).toEqual([["/feedback", reportFeedback(target)]]);
  });

  it("says so when it could not be sent", async () => {
    const api = {
      post: async () => {
        throw new Error("offline");
      },
    } as unknown as ApiClient;
    expect(await sendReport(api, target)).toBe("failed");
  });
});
