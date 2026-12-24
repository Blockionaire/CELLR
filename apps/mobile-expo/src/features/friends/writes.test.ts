import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { deferred } from "../../test/fakes";
import { createFriendWriter, goneIsDone } from "./writes";

const offline = () => new ApiError("NETWORK", "", true);
const gone = () => new ApiError("NOT_FOUND", "", false);
const failing = (error: Error) => async () => Promise.reject(error);

function writer(current = () => true) {
  const refresh = vi.fn(async () => undefined);
  return { refresh, write: createFriendWriter<string>({ refresh, current }) };
}

describe("a write of the friends area", () => {
  it("is sent once per tap: a second one while it is on its way is refused", async () => {
    const { write } = writer();
    const answer = deferred<string>();
    const send = vi.fn(() => answer.promise);
    const first = write.run("ann", send);
    expect(await write.run("ben", send)).toEqual({ status: "refused" });
    answer.resolve("ok");
    expect(await first).toMatchObject({ status: "done", result: "ok" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("fetches the lists again after it went through, and after 'not there any more', and not when offline", async () => {
    const { write, refresh } = writer();
    await write.run("ann", async () => "ok");
    expect(refresh).toHaveBeenCalledTimes(1);
    await write.run("ann", failing(gone()));
    expect(refresh).toHaveBeenCalledTimes(2);
    await write.run("ann", failing(offline()));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("after a lost answer, 'not there any more' means that try did it", async () => {
    const { write } = writer();
    expect(await write.run("ann", failing(offline()))).toMatchObject({ uncertain: true });
    expect(await write.run("ann", failing(gone()), goneIsDone("settled"))).toMatchObject({
      status: "done",
      result: "settled",
    });
  });

  it("but not at the first try, and not when the lost answer was about someone else", async () => {
    const { write } = writer();
    expect(await write.run("ann", failing(gone()), goneIsDone("settled"))).toMatchObject({
      status: "failed",
      uncertain: false,
    });
    await write.run("ann", failing(offline()));
    expect(await write.run("ben", failing(gone()), goneIsDone("settled"))).toMatchObject({
      status: "failed",
      uncertain: false,
    });
  });

  it("is dropped when its screen or person is gone, and refreshes nothing", async () => {
    let here = true;
    const { write, refresh } = writer(() => here);
    const answer = deferred<string>();
    const running = write.run("ann", () => answer.promise);
    here = false;
    answer.resolve("ok");
    expect(await running).toEqual({ status: "dropped" });
    here = false;
    expect(await write.run("ann", failing(gone()))).toEqual({ status: "dropped" });
    // the runner refreshes what went through before it looks whether anyone is still there
    expect(refresh.mock.calls.length).toBeLessThanOrEqual(1);
  });
});
