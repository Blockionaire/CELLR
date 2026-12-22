import { describe, expect, it, vi } from "vitest";
import { jsonResponse } from "../test/fakes";
import type { Fetch } from "./client";
import { withWriteFaults } from "./faults";

const URL_ = "http://192.168.1.20:3000/api/v1/bottles";

describe('the debug switch "drop the next write\'s answer"', () => {
  it("passes everything through while it is off", async () => {
    const inner = vi.fn<Fetch>(async () => jsonResponse(201, { ok: true }));
    const { fetch } = withWriteFaults(inner);
    const response = await fetch(URL_, { method: "POST" });
    expect(response.status).toBe(201);
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it("lets the write reach the server, then fails the way a dropped connection does, once", async () => {
    const inner = vi.fn<Fetch>(async () => jsonResponse(201, { ok: true }));
    const { fetch, faults } = withWriteFaults(inner);
    faults.dropNextWriteResponse();
    expect(faults.isArmed()).toBe(true);

    await expect(fetch(URL_, { method: "POST", body: "{}" })).rejects.toThrow(
      new TypeError("Network request failed"),
    );
    expect(inner).toHaveBeenCalledTimes(1); // the server got it
    expect(faults.isArmed()).toBe(false);

    const again = await fetch(URL_, { method: "POST", body: "{}" });
    expect(again.status).toBe(201);
  });

  it("leaves reads alone and waits for the next write", async () => {
    const inner = vi.fn<Fetch>(async () => jsonResponse(200, {}));
    const { fetch, faults } = withWriteFaults(inner);
    faults.dropNextWriteResponse();
    await fetch("http://192.168.1.20:3000/api/v1/cellar", { method: "GET" });
    await fetch("http://192.168.1.20:3000/api/v1/cellar", {});
    expect(faults.isArmed()).toBe(true);
    await expect(fetch(URL_, { method: "PATCH" })).rejects.toBeInstanceOf(TypeError);
  });

  it("tells the screen when it is armed and when it has fired", async () => {
    const { fetch, faults } = withWriteFaults(async () => jsonResponse(201, {}));
    const listener = vi.fn();
    const unsubscribe = faults.subscribe(listener);
    faults.dropNextWriteResponse();
    faults.dropNextWriteResponse(); // already armed: no change
    await fetch(URL_, { method: "POST" }).catch(() => {});
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    faults.dropNextWriteResponse();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
