import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../../api/client";
import { fetchMe } from "../../api/cellar";
import { createSessionManager } from "../../auth/session";
import { createTokenStore } from "../../auth/token-store";
import { ENVIRONMENTS } from "../../config/env";
import { PermissionDeniedError, type Camera } from "../../scan/flow";
import { createPhotoFileRegistry } from "../../scan/photo-files";
import { fakeCellr, type ReceivedUpload } from "../../test/fake-cellr";
import { deferred, fakeFiles, fakeStorage, settle, tokens } from "../../test/fakes";
import { createAvatarPhoto } from "./avatar-photo";

/** A new profile photo over the real client, session and file registry: what is sent, for whom, and what is left. */

async function stack() {
  const server = fakeCellr();
  const h = server.household("Household A");
  server.member("user-a", h, "access-1");
  const session = createSessionManager({
    store: createTokenStore({
      storage: fakeStorage(),
      environment: "local",
      environments: ENVIRONMENTS,
      binding: "local|a|b",
    }),
    refresh: async () => tokens(2),
    now: () => 5_000,
  });
  await session.restore();
  await session.adopt(tokens(1));
  const network = vi.fn<Fetch>((input, init) => server.fetch(input, init));
  const api = createApiClient({ baseUrl: "http://192.168.1.20:3000", session, fetch: network });
  const disk = fakeFiles();
  const files = createPhotoFileRegistry(disk.fs);
  let n = 0;
  const take = vi.fn<Camera["take"]>(async () => {
    const uri = `file:///cache/square-${++n}.jpg`;
    disk.files.add(uri);
    files.add(uri);
    return { uri, width: 512, height: 512, thumbUri: null };
  });
  const me = session.getSnapshot().userId;
  const refresh = vi.fn(async () => {});
  const onSaved = vi.fn();
  const flow = createAvatarPhoto({
    api,
    camera: { take },
    files,
    stillHere: () => session.getSnapshot().userId === me,
    refresh,
    onSaved,
  });
  const lose = (when: "before" | "after") =>
    network.mockImplementationOnce(async (input, init) => {
      if (when === "after") await server.fetch(input, init);
      throw new TypeError("Network request failed");
    });
  const switchPerson = async () => {
    server.member("user-b", server.household("Household B"), "access-b");
    await session.adopt({ ...tokens(1), accessToken: "access-b", userId: "user-b" });
  };
  return { server, api, session, disk, files, take, flow, refresh, onSaved, lose, switchPerson };
}

describe("a new profile photo", () => {
  it("is sent once, as one JPEG for the person themselves, and leaves nothing on the phone", async () => {
    const s = await stack();
    expect(await s.flow.take("camera")).toEqual({ step: "saved" });
    expect(s.server.requests).toHaveLength(1);
    const sent = s.server.requests[0]!;
    expect(sent).toMatchObject({ method: "PUT", path: "/me/avatar", person: "user-a" });
    const upload = sent.body as ReceivedUpload;
    expect([...upload.fields]).toEqual([]);
    expect([...upload.files.keys()]).toEqual(["photo"]);
    expect(upload.files.get("photo")).toMatchObject({ filename: "avatar.jpg", type: "image/jpeg" });
    expect((await fetchMe(s.api)).avatarUrl).toMatch(/^\/api\/v1\/avatars\/user-a/);
    expect(s.refresh).toHaveBeenCalledTimes(1);
    expect(s.onSaved).toHaveBeenCalledTimes(1);
    expect(s.disk.files.size).toBe(0);
    expect(s.files.pending()).toEqual([]);
  });

  it("replaces the one there was", async () => {
    const s = await stack();
    await s.flow.take("library");
    const first = (await fetchMe(s.api)).avatarUrl;
    expect(await s.flow.take("library")).toEqual({ step: "saved" });
    expect((await fetchMe(s.api)).avatarUrl).not.toBe(first);
  });

  it("sends nothing when the person cancels or the camera is refused", async () => {
    const s = await stack();
    s.take.mockResolvedValueOnce(null);
    expect(await s.flow.take("library")).toEqual({ step: "idle" });
    s.take.mockRejectedValueOnce(new PermissionDeniedError("camera"));
    expect(await s.flow.take("camera")).toMatchObject({ step: "notTaken" });
    expect(s.server.requests).toEqual([]);
  });

  it("waits on the phone after a failure: another try saves it", async () => {
    const s = await stack();
    s.lose("before");
    expect(await s.flow.take("camera")).toMatchObject({ step: "failed", uncertain: true });
    expect(s.disk.files.size).toBe(1);
    expect(await s.flow.retry()).toEqual({ step: "saved" });
    expect(s.disk.files.size).toBe(0);
  });

  it("dropped after a lost answer: the profile is asked again, as it may be saved", async () => {
    const s = await stack();
    s.lose("after");
    await s.flow.take("camera");
    expect(s.refresh).not.toHaveBeenCalled();
    await s.flow.discard();
    expect(s.refresh).toHaveBeenCalledTimes(1);
    expect(s.disk.files.size).toBe(0);
  });

  it("is never sent for another person: not when they came while the camera was open", async () => {
    const s = await stack();
    const open = deferred<void>();
    const camera = s.take.getMockImplementation()!;
    s.take.mockImplementationOnce(async (source) => {
      await open.promise;
      return camera(source);
    });
    const taking = s.flow.take("camera");
    await settle();
    await s.switchPerson();
    open.resolve();
    expect(await taking).toEqual({ step: "idle" });
    expect(s.server.requests).toEqual([]);
    expect(s.disk.files.size).toBe(0);
  });

  it("…and not when a photo that failed is tried again after they signed in", async () => {
    const s = await stack();
    s.lose("before");
    await s.flow.take("camera");
    await s.switchPerson();
    expect(await s.flow.retry()).toEqual({ step: "idle" });
    expect(s.server.requests).toEqual([]);
    expect(s.disk.files.size).toBe(0);
    expect(s.onSaved).not.toHaveBeenCalled();
  });
});
