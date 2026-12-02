"use client";

import { useMutation } from "@tanstack/react-query";
import type { ScanResult } from "@cellr/domain";
import { track } from "@/lib/analytics";
import { api } from "@/lib/api";
import { sendTexture } from "@/features/cellar/hooks";
import { photoForm, preparePhoto } from "@/lib/photo";
import { readLabelText } from "./ocr";

/**
 * Sends a label photo to be kept and read. The phone shrinks it first (and drops the location the camera
 * wrote into it); the answer says what wine it is, or that it could not be read: the photo is kept either way.
 */
export interface ScanInput {
  file: Blob;
  /** The Bulk Scan session this photo belongs to (null: a single scan, or a batch the server does not track). */
  sessionId: string | null;
  /** This photo's own id within the batch (stable across retries); null outside a session. */
  sessionItem?: string | null;
}

/**
 * Sends one label photo and answers what the server read. A plain function, tied to no screen: once it is called
 * the request runs to its end and the returned promise settles, whether or not the component that asked is still
 * there. That is what lets a Bulk Scan batch (use-series.ts) keep an answer that arrives after the scanner was left:
 * the batch calls this, not a hook.
 */
export async function readLabelPhoto(input: Blob | ScanInput): Promise<ScanResult> {
  const { file, sessionId, sessionItem } =
    input instanceof Blob ? { file: input, sessionId: null, sessionItem: null } : input;
  const prepared = await preparePhoto(file);
  const form = photoForm(prepared);
  // A photo of a Bulk Scan session says so: the server counts it against the batch (and its limit of 20).
  if (sessionId) form.set("sessionId", sessionId);
  // …and which photo of it this is, so reading the same photo again is not counted as another photo.
  if (sessionId && sessionItem) form.set("sessionItem", sessionItem);
  // The label's printed text, read on the phone within a short budget, from the already shrunk photo: the server
  // may then recognise a known catalogue wine without the vision model. Not tried, not ready or nothing read:
  // the photo is sent as before.
  const reading = await readLabelText(prepared.photo).catch(() => null);
  if (reading) {
    form.set("labelText", reading.text ?? "");
    form.set("labelTextMs", String(reading.ms));
  }
  const result = await api.upload<ScanResult>("/scans", form);
  // Where the AI found the label: straighten it in the background, so the 3D bottle wears just the label.
  // Nobody waits for this, and if it fails the whole photo is simply used instead.
  if (result.labelCorners) void sendTexture(result.image.id, prepared.photo, result.labelCorners);
  return result;
}

/**
 * `readLabelPhoto` with the scan's analytics around it (started, completed or failed; never a wine, text or photo).
 * The same events `useScan` sends, for callers that are not a component.
 */
export async function readLabel(input: Blob | ScanInput): Promise<ScanResult> {
  track("wine_scan_started");
  try {
    const result = await readLabelPhoto(input);
    track(result.outcome === "unread" ? "wine_scan_failed" : "wine_scan_completed", {
      outcome: result.outcome,
      // which path answered (no wine, text or photo in it): the photo cache, the label text, or the model
      path: result.remembered ? "photo_cache" : result.fromText ? "label_text" : "vision",
      // with the resolver: whether the match was exact, a choice, or nothing (a status word, never a wine)
      ...(result.resolution ? { resolution: result.resolution.status } : {}),
    });
    return result;
  } catch (error) {
    track("wine_scan_failed", { outcome: "error" });
    throw error;
  }
}

/**
 * The same reading as a mutation, for a screen that shows its progress (a single scan). The request itself is
 * `readLabel`: a mutation that was started is not cancelled when its component goes away, and its promise
 * (`mutateAsync`) still settles; a batch should call `readLabel` directly all the same, so that nothing about it
 * depends on a component's lifetime.
 */
export function useScan() {
  return useMutation({
    // Offline, a mutation waits by default until the connection is back and then goes by itself. A reading is paid
    // and asked for: without a connection it fails at once ("no connection, your photo is still here"), and is sent
    // again only when the person says so.
    networkMode: "always",
    mutationFn: readLabel,
  });
}
