import { describe, expect, it } from "vitest";
import { EXPORT_READABLE_MAX_BYTES, exportBody } from "./body";

describe("exportBody", () => {
  it("is indented while it is small", () => {
    expect(exportBody({ a: 1 })).toBe('{\n  "a": 1\n}');
  });

  it("drops the indentation once indented it would pass the limit, and keeps the same data", () => {
    const line = { rackId: "x".repeat(36), wine: { name: "Wine", year: 2019 }, from: { shelf: 1 } };
    const data = { history: Array.from({ length: 20_000 }, () => line) };
    const body = exportBody(data);
    expect(Buffer.byteLength(JSON.stringify(data, null, 2))).toBeGreaterThan(
      EXPORT_READABLE_MAX_BYTES,
    );
    expect(body).toBe(JSON.stringify(data));
    expect(JSON.parse(body)).toEqual(data);
  });
});
