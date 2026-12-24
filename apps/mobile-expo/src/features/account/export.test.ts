import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../../api/client";
import { SignedOutError } from "../../auth/tokens";
import { createPhotoFileRegistry } from "../../scan/photo-files";
import { fakeFiles } from "../../test/fakes";
import { exportMyData, type ExportDevice } from "./export";

/** "Download my data": one file, shared once, and nothing of it left on the phone. */

const DATA = { app: "cellr", version: 1, exportedAt: "2026-12-22T19:00:00.000Z", bottles: [] };

function stack() {
  const disk = fakeFiles();
  const files = createPhotoFileRegistry(disk.fs);
  let generation = 1;
  const get = vi.fn(async (): Promise<unknown> => DATA);
  const api = { generation: () => generation, get } as unknown as ApiClient;
  const written = new Map<string, string>();
  const device = {
    fileFor: (name: string) => `file:///cache/DataExport/${name}`,
    write: vi.fn((uri: string, text: string) => {
      disk.files.add(uri);
      written.set(uri, text);
    }),
    share: vi.fn(async (uri: string) => {
      expect(disk.files.has(uri)).toBe(true); // still there while the share sheet is open
    }),
  } satisfies ExportDevice;
  const screen = { here: true };
  const run = () => exportMyData({ api, files, device, current: () => screen.here });
  return { disk, files, get, device, written, screen, run, next: () => (generation += 1) };
}

describe("downloading my data", () => {
  it("shares the web's file, by its name, and deletes it when the share sheet closes", async () => {
    const s = stack();
    await s.run();
    const uri = "file:///cache/DataExport/cellr-2026-12-22.json";
    expect(s.get).toHaveBeenCalledWith("/export", { timeoutMs: 65_000 }); // the route may take 60 s
    expect(s.device.share).toHaveBeenCalledExactlyOnceWith(uri);
    expect(JSON.parse(s.written.get(uri)!)).toEqual(DATA);
    expect(s.disk.files.size).toBe(0);
    expect(s.files.pending()).toEqual([]);
  });

  it("leaves no file when writing or sharing fails", async () => {
    const s = stack();
    s.device.share.mockRejectedValueOnce(new Error("no share sheet"));
    await expect(s.run()).rejects.toThrow("no share sheet");
    expect(s.disk.files.size).toBe(0);
  });

  it("shares nothing when the screen went away meanwhile", async () => {
    const s = stack();
    s.get.mockImplementationOnce(async () => {
      s.screen.here = false;
      return DATA;
    });
    await s.run();
    expect(s.device.write).not.toHaveBeenCalled();
  });

  it("shares nothing after a sign-out started, or another session began", async () => {
    const wiped = stack();
    wiped.device.write.mockImplementationOnce((uri) => {
      wiped.disk.files.add(uri);
      void wiped.files.wipe();
    });
    await expect(wiped.run()).rejects.toBeInstanceOf(SignedOutError);
    expect(wiped.device.share).not.toHaveBeenCalled();
    expect(wiped.disk.files.size).toBe(0);

    const changed = stack();
    changed.get.mockImplementationOnce(async () => {
      changed.next();
      return DATA;
    });
    await expect(changed.run()).rejects.toBeInstanceOf(SignedOutError);
    expect(changed.device.share).not.toHaveBeenCalled();
  });
});
