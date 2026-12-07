import "server-only";

/**
 * The export file's text. Readable (indented) as long as that stays well inside what one response of the hosting can
 * carry (about 4.5 MB); a larger export is written without indentation, which keeps the same data at roughly 60% of
 * the size. Measured on Shared Racks history lines (ADR-010 §15.5): about 340-400 bytes a line compact and 550-610
 * indented, so the 8000 lines a granted access request allows stay near 3 MB.
 */
export const EXPORT_READABLE_MAX_BYTES = 3_000_000;

export function exportBody(data: unknown): string {
  const readable = JSON.stringify(data, null, 2);
  return Buffer.byteLength(readable, "utf8") <= EXPORT_READABLE_MAX_BYTES
    ? readable
    : JSON.stringify(data);
}
