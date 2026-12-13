import "server-only";
import { randomUUID } from "node:crypto";
import type { ExportV2Parts } from "./service";

/**
 * Export version 2 as a STREAMED response body (ADR-010 §15.5: no limit of lines). The document is written as
 * `JSON.stringify(data, null, 2)` writes it, except that the shared-rack history goes in page by page as the database
 * reads it, one line of history to a line of the file. A page is asked for only when the one before has been taken by
 * the reader (the stream's pull), so the server holds one page at a time, whatever the size of the history; a streamed
 * response has no size limit on the hosting (its duration is the route's maxDuration). Without a shared-rack section
 * the whole document is one chunk, exactly as before.
 *
 * If a page fails (the database, or a cursor whose line went: `export_cursor_gone`), the stream errors and the file
 * ends unfinished, which no JSON reader accepts: an export is never quietly short.
 */
export function exportV2Stream(parts: ExportV2Parts): ReadableStream<Uint8Array> {
  const { data, history } = parts;
  if (!history || !data.sharedRacks) return streamedJson(data, null, null);
  const token = `cellr-history-${randomUUID()}`;
  return streamedJson(
    { ...data, sharedRacks: { ...data.sharedRacks, history: token } },
    token,
    history(),
  );
}

/**
 * Pure: `document` as indented JSON, with the one string value `token` replaced by the array that `pages` give, read
 * a page at a time as the stream is read. The token is random per export, so no value of the person's own data can
 * be it; it must be in the document exactly once.
 */
export function streamedJson(
  document: unknown,
  token: string | null,
  pages: AsyncIterable<unknown[]> | null,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const text = JSON.stringify(document, null, 2);
  if (token === null || pages === null)
    return new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(text));
        controller.close();
      },
    });
  const quoted = JSON.stringify(token);
  const at = text.indexOf(quoted);
  if (at < 0 || text.indexOf(quoted, at + quoted.length) >= 0)
    throw new Error("streamedJson: the token must be in the document exactly once");
  const prefix = text.slice(0, at);
  const suffix = text.slice(at + quoted.length);
  const lastLine = prefix.slice(prefix.lastIndexOf("\n") + 1); // e.g. `    "history": `
  const indent = lastLine.length - lastLine.trimStart().length;
  const itemIndent = " ".repeat(indent + 2);
  let iterator: AsyncIterator<unknown[]> | null = null;
  let written = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (iterator === null) {
        iterator = pages[Symbol.asyncIterator]();
        controller.enqueue(encoder.encode(prefix + "["));
        return;
      }
      for (;;) {
        const next = await iterator.next();
        if (next.done) {
          controller.enqueue(
            encoder.encode((written === 0 ? "]" : `\n${" ".repeat(indent)}]`) + suffix),
          );
          controller.close();
          return;
        }
        if (next.value.length === 0) continue;
        let chunk = "";
        for (const line of next.value) {
          chunk += `${written === 0 ? "\n" : ",\n"}${itemIndent}${JSON.stringify(line)}`;
          written += 1;
        }
        controller.enqueue(encoder.encode(chunk));
        return;
      }
    },
    async cancel() {
      await iterator?.return?.();
    },
  });
}
