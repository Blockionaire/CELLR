import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { encodeMultipart } from "./multipart";
import { scanBody } from "./scan";
import { parseMultipart, partBytes, type ParsedPart } from "../test/parse-multipart";

/**
 * The upload as the phone sends it. Expo SDK 58 installs `expo/fetch` as the global `fetch`; these tests run its own
 * body code (expo/src/winter/fetch/RequestUtils.ts and convertFormData.ts, the installed version, unchanged), and parse
 * what we send the way the server does (`request.formData()`, the platform's own multipart parser).
 */

const require = createRequire(import.meta.url);
const EXPO_FETCH = join(dirname(require.resolve("expo/package.json")), "src", "winter", "fetch");

interface ExpoRequestUtils {
  normalizeBodyInitAsync(body: unknown): Promise<{
    body: Uint8Array | null;
    defaultHeaders?: [string, string][];
    overriddenHeaders?: [string, string][];
  }>;
}
interface ExpoConvertFormData {
  convertFormDataAsync(form: unknown): Promise<{ body: Uint8Array; boundary: string }>;
}

const expoModule = <T>(file: string) =>
  import(/* @vite-ignore */ pathToFileURL(join(EXPO_FETCH, file)).href) as Promise<T>;

/** A JPEG-ish file: every byte value, including CR, LF and "-", so the encoding cannot be text-only by accident. */
const jpeg = (size: number, seed = 0) =>
  Uint8Array.from({ length: size }, (_, i) =>
    i === 0 ? 0xff : i === 1 ? 0xd8 : (i * 31 + seed) % 256,
  );

const parse = parseMultipart;
const fileBytes = partBytes;

describe("the scan upload, as bytes", () => {
  it("is read by a standard multipart parser as the photo, its small copy and the side, byte for byte", async () => {
    const files = new Map([
      ["file:///cache/photo.jpg", jpeg(5000)],
      ["file:///cache/thumb.jpg", jpeg(700, 3)],
    ]);
    const body = await scanBody(
      {
        uri: "file:///cache/photo.jpg",
        width: 1600,
        height: 1200,
        thumbUri: "file:///cache/thumb.jpg",
      },
      async (uri) => files.get(uri)!,
    );

    expect(body.contentType).toMatch(
      /^multipart\/form-data; boundary=----CellrFormBoundary\w{24}$/,
    );
    const form = await parse(body.bytes, body.contentType);
    const photo = form.get("photo") as Exclude<ParsedPart, string>;
    expect(photo.name).toBe("label.jpg");
    expect(photo.type).toBe("image/jpeg");
    expect(await fileBytes(photo)).toEqual(files.get("file:///cache/photo.jpg"));
    expect((form.get("thumb") as Exclude<ParsedPart, string>).name).toBe("thumb.jpg");
    expect(await fileBytes(form.get("thumb"))).toEqual(files.get("file:///cache/thumb.jpg"));
    expect(form.get("side")).toBe("front");
    expect([...form.keys()]).toEqual(["photo", "thumb", "side"]);
  });

  it("leaves the small copy out when there is none", async () => {
    const body = await scanBody(
      { uri: "file:///cache/photo.jpg", width: 1600, height: 1200, thumbUri: null },
      async () => jpeg(100),
    );
    expect([...(await parse(body.bytes, body.contentType)).keys()]).toEqual(["photo", "side"]);
  });

  it("never picks a boundary that occurs in a part", async () => {
    // The first boundary drawn is all "A": put it in the photo, so the encoder must draw another.
    let draws = 0;
    const random = () => (draws++ < 24 ? 0 : 0.5);
    const clash = new TextEncoder().encode(`xx----CellrFormBoundary${"A".repeat(24)}xx`);
    const body = encodeMultipart(
      [{ name: "photo", filename: "label.jpg", type: "image/jpeg", bytes: clash }],
      random,
    );
    expect(body.contentType).not.toContain("A".repeat(24));
    expect(await fileBytes((await parse(body.bytes, body.contentType)).get("photo"))).toEqual(
      clash,
    );
  });

  it("refuses a quote or a line break in a name instead of writing a broken header", () => {
    expect(() => encodeMultipart([{ name: 'a"b', value: "x" }])).toThrow(
      /invalid multipart header/,
    );
    expect(() =>
      encodeMultipart([{ name: "photo", filename: "a\r\nb", type: "image/jpeg", bytes: jpeg(4) }]),
    ).toThrow(/invalid multipart header/);
  });
});

describe("Expo's fetch (SDK 58), its own code", () => {
  // Expo ships these as TypeScript sources: the first import transforms them, which is slow on a busy machine.
  let requestUtils: ExpoRequestUtils;
  let formData: ExpoConvertFormData;
  beforeAll(async () => {
    requestUtils = await expoModule<ExpoRequestUtils>("RequestUtils.ts");
    formData = await expoModule<ExpoConvertFormData>("convertFormData.ts");
  }, 120_000);

  it("sends our bytes unchanged, and sets no content type of its own over ours", async () => {
    const { normalizeBodyInitAsync } = requestUtils;
    const body = await scanBody(
      { uri: "file:///cache/photo.jpg", width: 1600, height: 1200, thumbUri: null },
      async () => jpeg(3000),
    );
    const sent = await normalizeBodyInitAsync(body.bytes);
    expect(sent.body).toEqual(body.bytes);
    expect(sent.body!.byteLength).toBe(body.bytes.byteLength);
    expect(sent.defaultHeaders).toBeUndefined();
    expect(sent.overriddenHeaders).toBeUndefined();
  });

  it("refuses React Native's { uri, name, type } file part: why the upload is not a FormData (the bug it fixes)", async () => {
    const { convertFormDataAsync } = formData;
    const reactNativeForm = {
      entries: () => [
        ["photo", { uri: "file:///cache/photo.jpg", name: "label.jpg", type: "image/jpeg" }],
        ["side", "front"],
      ],
    };
    await expect(convertFormDataAsync(reactNativeForm)).rejects.toThrow(
      "Unsupported FormDataPart implementation",
    );
  });
});
