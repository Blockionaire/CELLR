import { describe, expect, it, vi } from "vitest";
import type { ApiClient, RequestOptions } from "./client";
import type { MultipartBody } from "./multipart";
import { scanLabel } from "./scan";

const PHOTO = {
  uri: "file:///cache/photo.jpg",
  width: 1600,
  height: 1200,
  thumbUri: "file:///cache/thumb.jpg",
};

/** An API whose session generation the test moves, recording what each upload was bound to. */
function fakeApi() {
  let generation = 7;
  const postMultipart = vi.fn(
    async (_path: string, _body: MultipartBody, _options?: RequestOptions) => ({}),
  );
  const api = { generation: () => generation, postMultipart } as unknown as ApiClient;
  return { api, postMultipart, changeHands: () => (generation += 1) };
}

describe("the scan upload belongs to the session it began in", () => {
  it("takes the generation before the first file is read, however long the reads take", async () => {
    const { api, postMultipart, changeHands } = fakeApi();
    // The session changes hands while the files are being read.
    const read = vi.fn(async (uri: string) => {
      if (uri.includes("thumb")) changeHands();
      return new Uint8Array([1, 2, 3]);
    });
    await scanLabel(api, PHOTO, read);
    expect(postMultipart).toHaveBeenCalledTimes(1);
    // Bound to the generation of before the reads: the client then refuses it (api/client.ts, `generation`).
    expect(postMultipart.mock.calls[0]![2]).toMatchObject({ generation: 7 });
  });

  it("sends nothing when the check before sending says the scan has ended", async () => {
    const { api, postMultipart } = fakeApi();
    const gone = new Error("the scan was ended");
    await expect(
      scanLabel(api, PHOTO, async () => new Uint8Array([1]), {
        beforeSend: () => {
          throw gone;
        },
      }),
    ).rejects.toBe(gone);
    expect(postMultipart).not.toHaveBeenCalled();
  });
});

describe("a photo of a batch", () => {
  const fields = (body: MultipartBody) =>
    Object.fromEntries(
      [...new TextDecoder().decode(body.bytes).matchAll(/name="(\w+)"\r\n\r\n([^\r\n]*)/g)].map(
        (m) => [m[1], m[2]],
      ),
    );

  it("names its batch and its own id in it; a single scan names neither", async () => {
    const { api, postMultipart } = fakeApi();
    const read = async () => new Uint8Array([1]);
    await scanLabel(api, PHOTO, read, { session: { sessionId: "s-1", sessionItem: "i-1" } });
    await scanLabel(api, PHOTO, read);
    expect(fields(postMultipart.mock.calls[0]![1])).toEqual({
      side: "front",
      sessionId: "s-1",
      sessionItem: "i-1",
    });
    expect(fields(postMultipart.mock.calls[1]![1])).toEqual({ side: "front" });
  });
});
