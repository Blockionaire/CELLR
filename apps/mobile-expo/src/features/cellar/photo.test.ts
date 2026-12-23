import type { WineSummary } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../../api/client";
import type { LocalPhoto } from "../../api/scan";
import { createSessionManager } from "../../auth/session";
import { createTokenStore } from "../../auth/token-store";
import { ENVIRONMENTS } from "../../config/env";
import { PermissionDeniedError, type Camera } from "../../scan/flow";
import { createPhotoFileRegistry } from "../../scan/photo-files";
import { fakeCellr } from "../../test/fake-cellr";
import { deferred, fakeFiles, fakeStorage, settle, tokens } from "../../test/fakes";
import type { PhotoSaveState } from "../photo/photo-save";
import { createLabelPhoto } from "./photo";

/** A wine's own label photo over the real client, session and file registry: what is sent, kept and deleted. */

const WINE: WineSummary = {
  id: "wine-a",
  producer: "Domaine Fictif",
  name: "Cuvée Alpha",
  type: "red",
  countryCode: "FR",
  region: null,
};
const VINTAGE = "vintage-wine-a:2019";
const FRONT = `${VINTAGE}:front`;

async function stack(side: "front" | "back" = "front") {
  const server = fakeCellr();
  const h = server.household("Household A", [WINE]);
  h.bottles.push({
    id: "bottle-1",
    wineId: WINE.id,
    year: 2019,
    imageId: null,
    locationId: null,
    row: null,
    col: null,
  });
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
    n += 1;
    const photo: LocalPhoto = {
      uri: `file:///cache/${n}.jpg`,
      width: 1200,
      height: 1600,
      thumbUri: `file:///cache/${n}-small.jpg`,
    };
    for (const uri of [photo.uri, photo.thumbUri!]) {
      disk.files.add(uri);
      files.add(uri);
    }
    return photo;
  });
  const scope = { here: true };
  const refresh = vi.fn(async () => {});
  const onSaved = vi.fn();
  const seen: PhotoSaveState["step"][] = [];
  const flow = createLabelPhoto({
    api,
    camera: { take },
    files,
    vintageId: VINTAGE,
    side,
    stillHere: () => scope.here,
    refresh,
    onChange: (state) => seen.push(state.step),
    onSaved,
  });
  const sent = () => server.requests.map((r) => `${r.method} ${r.path}`);
  /** The next request answered this way instead, before or after the server handled it. */
  const lose = (when: "before" | "after") =>
    network.mockImplementationOnce(async (input, init) => {
      if (when === "after") await server.fetch(input, init);
      throw new TypeError("Network request failed");
    });
  return { server, h, session, disk, files, take, flow, scope, refresh, onSaved, seen, sent, lose };
}

describe("a new label photo", () => {
  it("is kept for the household, then put on the wine, and leaves nothing on the phone", async () => {
    const s = await stack("back");
    expect(await s.flow.take("camera")).toEqual({ step: "saved" });
    expect(s.sent()).toEqual(["POST /images", `PUT /cellar/${encodeURIComponent(VINTAGE)}/photo`]);
    expect(s.h.photos.get(`${VINTAGE}:back`)).toBe(s.h.images[0]);
    expect(s.seen).toEqual(["taking", "saving", "saved"]);
    expect(s.refresh).toHaveBeenCalledTimes(1);
    expect(s.onSaved).toHaveBeenCalledTimes(1);
    expect(s.disk.files.size).toBe(0);
    expect(s.files.pending()).toEqual([]);
  });

  it("sends the side with the photo, and no label is read", async () => {
    const s = await stack("back");
    await s.flow.take("library");
    const upload = s.server.requests[0]!.body as { fields: Map<string, string> };
    expect(upload.fields.get("side")).toBe("back");
    expect(s.sent().some((line) => line.includes("/scans"))).toBe(false);
  });

  it("does nothing when the person cancels, and says when the camera is refused", async () => {
    const s = await stack();
    s.take.mockResolvedValueOnce(null);
    expect(await s.flow.take("camera")).toEqual({ step: "idle" });
    s.take.mockRejectedValueOnce(new PermissionDeniedError("camera"));
    const state = await s.flow.take("camera");
    expect(state.step === "notTaken" && state.error instanceof PermissionDeniedError).toBe(true);
    expect(s.sent()).toEqual([]);
  });

  it("stays on the phone when it could not be sent, and one more try saves it", async () => {
    const s = await stack();
    s.lose("before");
    expect(await s.flow.take("camera")).toMatchObject({ step: "failed", uncertain: true });
    expect(s.disk.files.size).toBe(2);
    expect(await s.flow.retry()).toEqual({ step: "saved" });
    expect(s.h.images).toHaveLength(1);
    expect(s.disk.files.size).toBe(0);
  });

  it("is not uploaded again once the household has it", async () => {
    const s = await stack();
    // The upload is answered; putting it on the wine is not.
    vi.spyOn(s.h.photos, "set").mockImplementationOnce(() => {
      throw new TypeError("Network request failed");
    });
    expect(await s.flow.take("camera")).toMatchObject({ step: "failed", uncertain: true });
    // Its files are gone already: the household has the photo.
    expect(s.disk.files.size).toBe(0);
    expect(await s.flow.retry()).toEqual({ step: "saved" });
    expect(s.sent().filter((line) => line === "POST /images")).toHaveLength(1);
  });

  it("is dropped with its files when the person chooses so, or leaves the page", async () => {
    const s = await stack();
    s.lose("before");
    await s.flow.take("camera");
    await s.flow.discard();
    expect(s.flow.state()).toEqual({ step: "idle" });
    expect(s.disk.files.size).toBe(0);
    s.lose("before");
    await s.flow.take("camera");
    await s.flow.leave();
    expect(s.disk.files.size).toBe(0);
  });

  it("still arrives when the page is left while it is being saved", async () => {
    const s = await stack();
    const saving = s.flow.take("camera");
    await settle();
    await s.flow.leave();
    await saving;
    expect(s.h.photos.get(FRONT)).toBe(s.h.images[0]);
    expect(s.onSaved).toHaveBeenCalledTimes(1);
    expect(s.disk.files.size).toBe(0);
  });

  it("never reaches another person or household", async () => {
    const s = await stack();
    // The household changed while the camera was open.
    const taken = deferred<void>();
    const camera = s.take.getMockImplementation()!;
    s.take.mockImplementationOnce(async (source) => {
      await taken.promise;
      return camera(source);
    });
    const before = s.flow.take("camera");
    s.scope.here = false;
    taken.resolve();
    expect(await before).toEqual({ step: "idle" });
    expect(s.sent()).toEqual([]);
    expect(s.disk.files.size).toBe(0);
  });

  it("is refused after a sign-out, whoever signs in next", async () => {
    const s = await stack();
    s.lose("before");
    await s.flow.take("camera");
    s.server.member("user-b", s.server.household("Household B"), "access-b");
    await s.session.adopt({ ...tokens(1), accessToken: "access-b", userId: "user-b" });
    const requests = s.sent().length;
    expect(await s.flow.retry()).toEqual({ step: "idle" });
    expect(s.sent()).toHaveLength(requests);
    expect(s.disk.files.size).toBe(0);
  });
});
