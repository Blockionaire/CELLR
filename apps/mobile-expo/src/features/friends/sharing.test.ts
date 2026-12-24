import type { SharingView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { fetchSharing } from "../../api/friends";
import { sharingKey } from "../../api/keys";
import { friendsApp, ME } from "../../test/friends-app";
import { editSetting, settingOf, settleConflict, type ShareEdits } from "./model";
import { saveShareEdits } from "./sharing";

/** The form was opened when I shared everything with all friends. */
async function setup() {
  const app = friendsApp();
  app.friends.shares(ME, { ratings: "friends", taste: "friends", cellar: "friends" });
  const opened = await fetchSharing(app.api);
  app.client.setQueryData(sharingKey(ME), opened);
  const saved = () => fetchSharing(app.api);
  const shown = () => app.client.getQueryData<SharingView>(sharingKey(ME))!;
  const save = (edits: ShareEdits) => saveShareEdits(app.api, app.client, ME, edits);
  const puts = () => app.sent().filter((request) => request === "PUT /sharing").length;
  return { ...app, opened, saved, shown, save, puts };
}
const nobody = { mode: "none" as const, picks: [] };

describe("saving what I share", () => {
  it("leaves alone what was switched off on the web meanwhile", async () => {
    const { friends, opened, save, saved, shown } = await setup();
    const edits = editSetting({}, opened, "taste", nobody);
    friends.shares(ME, { cellar: "none" });
    expect(await save(edits)).toEqual({ asks: [] });
    expect((await saved()).modes).toEqual({ ratings: "friends", taste: "none", cellar: "none" });
    expect(shown().modes).toEqual((await saved()).modes);
  });

  it("asks when the same setting was changed there too, and sends nothing until I chose", async () => {
    const { friends, opened, save, saved, shown, puts } = await setup();
    let edits = editSetting({}, opened, "cellar", { mode: "chosen", picks: ["ben"] });
    edits = editSetting(edits, opened, "taste", nobody);
    friends.shares(ME, { cellar: "none" });
    expect(await save(edits)).toEqual({ asks: ["cellar"] });
    expect(puts()).toBe(0);
    expect(shown().modes.cellar).toBe("none"); // the newest is what the question is about

    expect(await save(settleConflict(edits, shown(), "cellar", "now"))).toEqual({ asks: [] });
    expect((await saved()).modes).toEqual({ ratings: "friends", taste: "none", cellar: "none" });
  });

  it("my choice after all is saved, and asked again if it changed once more", async () => {
    const { friends, opened, save, saved, shown } = await setup();
    const edits = editSetting({}, opened, "cellar", { mode: "chosen", picks: ["ben"] });
    friends.shares(ME, { cellar: "none" });
    await save(edits);
    const mine = settleConflict(edits, shown(), "cellar", "mine");
    friends.shares(ME, { cellar: "chosen" }, { cellar: ["cas"] });
    expect(await save(mine)).toEqual({ asks: ["cellar"] });
    expect(await save(settleConflict(mine, shown(), "cellar", "mine"))).toEqual({ asks: [] });
    expect(settingOf(await saved(), "cellar")).toEqual({ mode: "chosen", picks: ["ben"] });
  });

  it("again after a lost answer sends nothing twice", async () => {
    const { opened, save, saved, puts, network, loseAnswer } = await setup();
    const edits = editSetting({}, opened, "ratings", nobody);
    const answer = network.getMockImplementation()!;
    network.mockImplementationOnce(answer); // the read
    loseAnswer(); // the save
    await expect(save(edits)).rejects.toMatchObject({ code: "NETWORK" });
    expect(await save(edits)).toEqual({ asks: [] });
    expect(puts()).toBe(1);
    expect((await saved()).modes.ratings).toBe("none");
  });

  it("saves nothing when what is set now cannot be read", async () => {
    const { opened, save, offline, puts } = await setup();
    offline();
    await expect(save(editSetting({}, opened, "cellar", nobody))).rejects.toBeDefined();
    expect(puts()).toBe(0);
  });
});
