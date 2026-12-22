/** A part as the platform's own parser hands it back: a string, or a file. */
export type ParsedPart =
  string | { name: string; type: string; arrayBuffer(): Promise<ArrayBuffer> };

/** The standard FormData API (React Native's own typings, loaded for this app, declare a smaller FormData). */
export interface ParsedForm {
  get(name: string): ParsedPart | null;
  keys(): IterableIterator<string>;
  entries(): IterableIterator<[string, ParsedPart]>;
}

/** Parses a multipart body the way the server does (`request.formData()` in Node, the same parser). */
export const parseMultipart = async (bytes: Uint8Array, contentType: string): Promise<ParsedForm> =>
  (await new Response(bytes as Uint8Array<ArrayBuffer>, {
    headers: { "content-type": contentType },
  }).formData()) as unknown as ParsedForm;

/** A file part's bytes. */
export const partBytes = async (part: ParsedPart | null): Promise<Uint8Array> => {
  if (part === null || typeof part === "string") throw new Error("not a file part");
  return new Uint8Array(await part.arrayBuffer());
};
