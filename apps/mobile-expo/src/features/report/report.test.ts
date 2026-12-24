import { ContentReportSchema, SubmitFeedbackSchema } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { SafetyNotReadyError } from "../../api/safety";
import { catalog } from "../../i18n/catalog";
import { friendsApp, ME } from "../../test/friends-app";
import { createFriendWriter } from "../friends/writes";
import type { Translate } from "../places/copy";
import {
  canReport,
  reportAndRemember,
  reportedIn,
  reportFeedback,
  reportKey,
  safetyErrorText,
  sendReport,
  type HouseholdItem,
  type ReportWords,
} from "./report";

const OTHER = "22222222-2222-4222-8222-222222222222";
const HOUSEHOLD = "33333333-3333-4333-8333-333333333333";
const RUDE: ReportWords = { reason: "offensive", detail: "  Second time.  " };
const t = createTranslator({ locale: "en", messages: catalog.en }) as unknown as Translate;

const photo: HouseholdItem = {
  kind: "photo",
  id: "photo-1",
  authorId: OTHER,
  householdId: HOUSEHOLD,
  refs: { vintage: "v-9", bottle: null },
};
const note: HouseholdItem = { ...photo, kind: "tasting", id: "tasting-1", written: true };

describe("who may report what", () => {
  it("offers Report on someone else's item, never on my own", () => {
    expect(canReport({ authorId: OTHER }, ME)).toBe(true);
    expect(canReport({ authorId: ME }, ME)).toBe(false);
  });

  it("offers nothing when the author is not known: it could be my own", () => {
    for (const authorId of [null, undefined, ""]) expect(canReport({ authorId }, ME)).toBe(false);
  });
});

describe("a report belongs to one item", () => {
  it("is the same item only for the same household, kind and id", () => {
    expect(reportKey(photo)).toBe(reportKey({ ...photo }));
    // a replaced photo on the same wine's page
    expect(reportKey({ ...photo, id: "photo-2" })).not.toBe(reportKey(photo));
    // the same id in another household, or as another kind of item
    expect(reportKey({ ...photo, householdId: "other-household" })).not.toBe(reportKey(photo));
    expect(reportKey({ ...photo, kind: "tasting" })).not.toBe(reportKey(photo));
    expect(reportKey({ ...photo, householdId: null })).not.toBe(reportKey(photo));
    expect(reportKey({ kind: "person", id: "x" })).not.toBe(reportKey({ kind: "note", id: "x" }));
  });

  it("cannot be made to collide by an id that contains the separator", () => {
    expect(reportKey({ kind: "photo", id: "a|b", householdId: "h" })).not.toBe(
      reportKey({ kind: "photo", id: "b", householdId: "h|a" }),
    );
  });

  // Screens are not rendered here (vitest.config.mts): this holds the button and the sheet to their key, so nothing
  // typed or sent is carried over to another item that the same screen shows in its place.
  it("keys its state by that item", () => {
    const button = readFileSync(join(__dirname, "report-button.tsx"), "utf8");
    expect(button).toContain("<ReportAction key={reportKey(props.target)} {...props} />");
    expect(button.indexOf("useState(")).toBeGreaterThan(button.indexOf("function ReportAction"));
    const sheet = readFileSync(join(__dirname, "..", "friends", "safety-sheet.tsx"), "utf8");
    expect(sheet).toContain("key={reportKey(about)}");
    expect(sheet.indexOf("useState(")).toBeGreaterThan(sheet.indexOf("function Safety({"));
  });
});

describe("where a report goes", () => {
  it("a person, a recommendation and a friend's note go to the reports, in a body the server accepts", async () => {
    const { api, friends, sent, network } = friendsApp();
    friends.person(OTHER, "fay", "FFFF2345", "Fay");
    friends.befriend(OTHER, ME);
    await sendReport(api, { kind: "person", id: OTHER }, RUDE);
    const recommendation = friends.recommend(OTHER, ME, "Rude");
    await sendReport(api, { kind: "recommendation", id: recommendation }, RUDE);
    expect(sent()).toEqual(["POST /reports", "POST /reports"]);
    const body = JSON.parse(network.mock.calls[0]![1].body as string) as unknown;
    expect(body).toEqual({
      kind: "person",
      id: OTHER,
      reason: "offensive",
      detail: "Second time.",
    });
    expect(ContentReportSchema.safeParse(body).success).toBe(true);
    expect(friends.feedback).toEqual([]);
  });

  it("a household member's written tasting goes to the reports as a note", async () => {
    const { api, friends } = friendsApp();
    friends.householdNote(note.id, OTHER);
    await sendReport(api, note, RUDE);
    expect(friends.reports).toEqual([
      { by: ME, kind: "note", id: note.id, reason: "offensive", detail: "Second time." },
    ]);
    expect(friends.feedback).toEqual([]);
  });

  it("a photo, and a tasting without a note, go through the feedback endpoint: the server has no kind for them", async () => {
    const { api, sent, friends } = friendsApp();
    await sendReport(api, photo, RUDE);
    await sendReport(api, { ...note, written: false }, RUDE);
    expect(sent()).toEqual(["POST /feedback", "POST /feedback"]);
    expect(friends.feedback[0]).toEqual(reportFeedback(photo, RUDE));
  });

  it("without migration 0086 a household's note still arrives, as feedback; a person is not available yet", async () => {
    const { api, sent, friends } = friendsApp();
    friends.rules.safety = false;
    await sendReport(api, note, RUDE);
    expect(sent()).toEqual(["POST /reports", "POST /feedback"]);
    expect(friends.feedback).toHaveLength(1);
    const refused = await sendReport(api, { kind: "person", id: OTHER }, RUDE).catch((e) => e);
    expect(refused).toBeInstanceOf(SafetyNotReadyError);
    expect(safetyErrorText(t, refused, { kind: "person", id: OTHER })).toBe(
      catalog.en.mobile.report.notReady,
    );
  });

  it("does not turn to feedback for any other failure", async () => {
    const { api, sent, friends, offline } = friendsApp();
    await expect(sendReport(api, note, RUDE)).rejects.toMatchObject({ code: "NOT_FOUND" });
    offline();
    await expect(sendReport(api, note, RUDE)).rejects.toMatchObject({ code: "NETWORK" });
    expect(sent()).toEqual(["POST /reports", "POST /reports"]);
    expect(friends.feedback).toEqual([]);
  });

  it("sends nothing of the person who left through the session of who came after", async () => {
    const { api, friends, network, session } = friendsApp();
    friends.rules.safety = false;
    const answer = network.getMockImplementation()!;
    network.mockImplementationOnce(async (input, init) => {
      const response = await answer(input, init);
      session.epoch += 1;
      return response;
    });
    await expect(sendReport(api, note, RUDE)).rejects.toBeInstanceOf(Error);
    expect(friends.feedback).toEqual([]);
  });
});

describe("what a report through feedback holds", () => {
  it("the kind and ids, the reason, and the reporter's own words", () => {
    const sent = reportFeedback(photo, RUDE);
    expect(SubmitFeedbackSchema.safeParse(sent).success).toBe(true);
    expect(sent).toEqual({
      category: "other",
      location: "report: photo",
      device: null,
      message: [
        "Content report from the app's Report action.",
        "kind: photo",
        "id: photo-1",
        `author: ${OTHER}`,
        `household: ${HOUSEHOLD}`,
        "vintage: v-9",
        "reason: offensive",
        "",
        "Second time.",
      ].join("\n"),
    });
  });

  it("never the item's text: a value that is not a plain id is left out", () => {
    const report = reportFeedback(
      { ...photo, refs: { note: "a few words someone wrote", "bad key": "x", vintage: "v-1" } },
      { reason: "spam", detail: "" },
    );
    expect(report.message).not.toContain("words");
    expect(report.message).not.toContain("bad key");
    expect(report.message).toContain("vintage: v-1");
    expect(report.message.endsWith("reason: spam")).toBe(true);
  });

  it("fits what the server takes with the longest words", () => {
    const long = reportFeedback(photo, { reason: "other", detail: "x".repeat(500) });
    expect(SubmitFeedbackSchema.safeParse(long).success).toBe(true);
  });
});

describe("what came of it", () => {
  const person = { kind: "person", id: OTHER } as const;

  it("is remembered for this session as part of the write, though the form was closed", async () => {
    const { api, client } = friendsApp();
    let here = true;
    const write = createFriendWriter<{ ok: true }>({
      refresh: async () => undefined,
      current: () => here,
    });
    const sending = write.run("report", () => reportAndRemember(api, client, ME, person, RUDE));
    here = false;
    expect(await sending).toEqual({ status: "dropped" });
    expect(reportedIn(client, ME)).toEqual([reportKey(person)]);
    expect(reportedIn(client, "someone-else")).toEqual([]);
  });

  it("after a lost answer is uncertain; sending it again keeps one report", async () => {
    const { api, client, friends, loseAnswer } = friendsApp();
    const write = createFriendWriter<{ ok: true }>({
      refresh: async () => undefined,
      current: () => true,
    });
    const send = () => reportAndRemember(api, client, ME, person, RUDE);
    loseAnswer();
    expect(await write.run("report", send)).toMatchObject({ status: "failed", uncertain: true });
    expect(reportedIn(client, ME)).toEqual([]);
    expect(await write.run("report", send)).toMatchObject({ status: "done" });
    expect(friends.reports).toHaveLength(1);
    expect(reportedIn(client, ME)).toEqual([reportKey(person)]);
  });

  it("says that the day's limit is reached, and that something is gone", async () => {
    const { api, friends } = friendsApp();
    const gone = await sendReport(api, { kind: "note", id: "x" }, RUDE).catch((e) => e);
    expect(safetyErrorText(t, gone, note)).toBe(catalog.en.mobile.report.gone);
    friends.rules.reportsLeft = 0;
    const limit = await sendReport(api, person, RUDE).catch((e) => e);
    expect(safetyErrorText(t, limit, person)).toBe(catalog.en.mobile.report.limit);
    // the feedback route's limit is an hour's, and blocking has its own
    for (const about of [photo, "block"] as const)
      expect(safetyErrorText(t, new ApiError("RATE_LIMITED", "", false), about)).toBe(
        catalog.en.errors.RATE_LIMITED,
      );
  });
});
