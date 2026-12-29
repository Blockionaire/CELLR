import { describe, expect, it } from "vitest";
import { forgetServerProfile, noteServerProfile, serverProfileSince } from "./server-profiles";

describe("server-profiles: the wines whose profile the server writes itself", () => {
  it("only an add that answered autoProfile: true is remembered, with its time", () => {
    noteServerProfile({ vintageId: "v1", autoProfile: true }, 1_000);
    noteServerProfile({ vintageId: "v2", autoProfile: false }, 1_000);
    noteServerProfile({ vintageId: "v3" }, 1_000);
    expect(serverProfileSince("v1")).toBe(1_000);
    expect(serverProfileSince("v2")).toBeNull();
    expect(serverProfileSince("v3")).toBeNull();
  });

  it("gives the answer back unchanged, and forgets on request", () => {
    const answer = { vintageId: "v4", autoProfile: true, bottles: 1 };
    expect(noteServerProfile(answer, 5)).toBe(answer);
    forgetServerProfile("v4");
    expect(serverProfileSince("v4")).toBeNull();
  });
});
