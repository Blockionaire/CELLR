/**
 * A multipart/form-data body, built here as bytes. Not through a FormData object, because neither platform route is
 * one this client can rely on:
 *
 * - Expo SDK 58 replaces the global `fetch` with `expo/fetch`, whose FormData conversion refuses React Native's
 *   `{ uri, name, type }` file parts ("Unsupported FormDataPart implementation",
 *   expo/src/winter/fetch/convertFormData.ts) and needs Blob-like parts instead;
 * - React Native's own `fetch` (only with EXPO_PUBLIC_USE_RN_FETCH) reads `{ uri }` parts but not Blob-like ones.
 *
 * A body of plain bytes is sent unchanged by `expo/fetch` (`normalizeBodyInitAsync`, proven by
 * multipart.test.ts against the installed module), with its exact length known up front: the server refuses an
 * upload whose size is not declared (`readForm`, apps/web/src/server/http.ts), so the client declares it
 * (api/client.ts, `content-length`).
 */

export type MultipartPart =
  | { name: string; value: string }
  | { name: string; filename: string; type: string; bytes: Uint8Array };

export interface MultipartBody {
  /** Over a plain ArrayBuffer: what `fetch`'s BodyInit takes. */
  bytes: Uint8Array<ArrayBuffer>;
  /** `multipart/form-data; boundary=…` */
  contentType: string;
}

const BOUNDARY_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** A boundary that does not occur in any part (checked, not assumed). */
function boundaryFor(parts: readonly MultipartPart[], random: () => number): string {
  for (;;) {
    let boundary = "----CellrFormBoundary";
    for (let i = 0; i < 24; i += 1)
      boundary += BOUNDARY_CHARS.charAt(Math.floor(random() * BOUNDARY_CHARS.length));
    const marker = new TextEncoder().encode(boundary);
    if (
      parts.every(
        (p) => !contains("bytes" in p ? p.bytes : new TextEncoder().encode(p.value), marker),
      )
    )
      return boundary;
  }
}

function contains(haystack: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

/** Names and file names are ours (no user input), but quotes and line breaks are refused rather than escaped. */
function headerValue(value: string): string {
  if (/["\r\n]/.test(value)) throw new Error(`invalid multipart header value: ${value}`);
  return value;
}

export function encodeMultipart(
  parts: readonly MultipartPart[],
  random: () => number = Math.random,
): MultipartBody {
  const boundary = boundaryFor(parts, random);
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  for (const part of parts) {
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${headerValue(part.name)}"`;
    if ("bytes" in part)
      head += `; filename="${headerValue(part.filename)}"\r\nContent-Type: ${headerValue(part.type)}`;
    chunks.push(encoder.encode(`${head}\r\n\r\n`));
    chunks.push("bytes" in part ? part.bytes : encoder.encode(part.value));
    chunks.push(encoder.encode("\r\n"));
  }
  chunks.push(encoder.encode(`--${boundary}--\r\n`));

  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes, contentType: `multipart/form-data; boundary=${boundary}` };
}
