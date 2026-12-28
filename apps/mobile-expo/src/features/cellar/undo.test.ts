import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { deferred, settle } from "../../test/fakes";
import { undoing, undoOf, Undos } from "./undo";

const A = { bottleId: "a" };
const B = { bottleId: "b" };

describe("Undo of one bottle while another's is on its way", () => {
  it("sends its own request and gets its own outcome, whichever answer comes first", async () => {
    const undos = new Undos<{ bottleId: string }, string>();
    const answers = { a: deferred<string>(), b: deferred<string>() };
    const sendA = vi.fn(() => answers.a.promise);
    const sendB = vi.fn(() => answers.b.promise);

    undos.start(A);
    const first = undos.run(A, sendA);
    undos.start(B); // an open that was still on its way when A's Undo was tapped
    const second = undos.run(B, sendB);
    expect(sendA).toHaveBeenCalledTimes(1);
    expect(sendB).toHaveBeenCalledTimes(1);

    let toldB = false;
    void second.then(() => (toldB = true));
    answers.a.resolve("a is back");
    expect(await first).toMatchObject({ status: "done", result: "a is back" });
    await settle();
    expect(toldB).toBe(false); // A's answer says nothing about B
    expect(undoOf(undos.all(), "b").status).toBe("pending");

    answers.b.reject(new ApiError("CONFLICT", "no", false));
    expect(await second).toMatchObject({ status: "failed" });
    expect(undoOf(undos.all(), "a").status).toBe("done");
  });

  it("keeps one that may have gone through, with its own bottle, whatever leaves after it", async () => {
    const undos = new Undos<{ bottleId: string }, string>();
    undos.start(A);
    await undos.run(A, () => Promise.reject(new ApiError("NETWORK", "", true)));
    undos.show("a");
    undos.start(B);
    await undos.run(B, async () => "b is back");
    undos.over("b");
    expect(undos.all()).toEqual([
      {
        of: A,
        inPage: true,
        state: expect.objectContaining({ status: "failed", uncertain: true }),
      },
    ]);
    const again = vi.fn(async () => "a is back");
    expect(await undos.run(A, again)).toMatchObject({ status: "done", attempts: 2 });
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("is sent once for one bottle, however often it is tapped", async () => {
    const undos = new Undos<{ bottleId: string }, string>();
    const answer = deferred<string>();
    const send = vi.fn(() => answer.promise);
    undos.start(A);
    const both = [undos.run(A, send), undos.run(A, send)];
    answer.resolve("back");
    await Promise.all(both);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("holds every other bottle back while it is on its way, and tells the page", async () => {
    const seen: string[] = [];
    const undos = new Undos<{ bottleId: string }, string>((all) =>
      seen.push(all.map((u) => `${u.of.bottleId}:${u.state.status}`).join(" ")),
    );
    const answer = deferred<string>();
    undos.start(A);
    const work = undos.run(A, () => answer.promise);
    expect(undoing(undos.all())).toBe(true);
    expect(undoing(undos.all(), "a")).toBe(false); // the open sheet shows this very one
    answer.resolve("back");
    await work;
    expect(undoing(undos.all())).toBe(false);
    undos.over("a");
    expect(seen).toEqual(["a:idle", "a:pending", "a:done", ""]);
  });
});
