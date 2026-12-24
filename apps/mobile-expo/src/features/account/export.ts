import { exportFileName } from "@cellr/domain";
import type { ApiClient } from "../../api/client";
import { fetchExport } from "../../api/export";
import { SignedOutError } from "../../auth/tokens";
import type { PhotoFileRegistry } from "../../scan/photo-files";

/**
 * "DOWNLOAD MY DATA": the web's own export (`GET /export`) as one readable file, handed to the iOS share sheet (save it
 * to Files, send it on, print it). The file exists only for that: it is written in the app's cache under a folder of its
 * own, registered with the files a wipe deletes (scan/photo-files.ts) before anything can fail, and deleted as soon as
 * the share sheet closes. When a sign-out started meanwhile, nothing is shared. A read, so it can be done as often as
 * the person likes.
 */

/** The device's side of it (device/export-file.ts). */
export interface ExportDevice {
  /** Where a file of this name is written: known before it is written, so it can be registered first. */
  fileFor(name: string): string;
  write(uri: string, text: string): void | Promise<void>;
  /** The iOS share sheet; answers when it has closed. */
  share(uri: string): Promise<void>;
}

export async function exportMyData(options: {
  api: ApiClient;
  files: Pick<PhotoFileRegistry, "add" | "forget" | "wipes">;
  device: ExportDevice;
  /** Whether the screen it was asked on is still there. */
  current: () => boolean;
}): Promise<void> {
  const { api, files, device, current } = options;
  const generation = api.generation();
  const wipes = files.wipes();
  const data = await fetchExport(api);
  if (!current()) return;
  const uri = device.fileFor(exportFileName(new Date(data.exportedAt)));
  files.add(uri);
  try {
    await device.write(uri, `${JSON.stringify(data, null, 2)}\n`);
    if (files.wipes() !== wipes || api.generation() !== generation) throw new SignedOutError();
    if (current()) await device.share(uri);
  } finally {
    await files.forget([uri]);
  }
}
