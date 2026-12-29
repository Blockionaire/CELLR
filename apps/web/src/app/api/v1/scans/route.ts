import { DomainError, IMAGE_SIDES, LABEL_TEXT_LIMITS, type ImageSide } from "@cellr/domain";
import { z } from "zod";
import { labelTimeLeft } from "@/server/ai/label-deadline";
import { authed, readForm } from "@/server/http";
import { LIMITS } from "@/server/ratelimit/service";
import { servicesFor } from "@/server/services";

// The AI's time ends well before this (server/ai/label-deadline.ts; its test reads this literal).
export const maxDuration = 60;

const bytesOf = async (value: FormDataEntryValue | null): Promise<Uint8Array | null> =>
  value instanceof File ? new Uint8Array(await value.arrayBuffer()) : null;

/**
 * What the phone's own OCR read on the label (Sprint S): a query only, bounded, never stored. Absent = not tried
 * (the photo is read by the model as before); empty = tried, nothing read.
 */
function labelTextOf(form: FormData) {
  const text = form.get("labelText");
  if (typeof text !== "string") return null;
  const ms = Number(form.get("labelTextMs"));
  return {
    text: text.slice(0, LABEL_TEXT_LIMITS.chars),
    ms: Number.isFinite(ms) ? ms : null,
  };
}

/** An optional uuid field of the form: absent or empty is "not sent"; anything else that is not a uuid is refused. */
function uuidField(form: FormData, name: string): string | null {
  const value = form.get(name);
  if (value === null || value === "") return null;
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new DomainError("VALIDATION");
  return parsed.data;
}

/**
 * POST multipart { photo, thumb?, side?, blurColor?, labelText?, labelTextMs?, sessionId?, sessionItem? } → keeps the photo, reads the label, and says what wine it
 * is (or may be) among the ones you already have. The photo is always kept; the answer may be "I couldn't read it".
 *
 * `sessionId` (Scanner 2.0) puts the photo in a batch started with POST /scan-sessions; `sessionItem` is the
 * client's own id for the photo, so reading it again is not counted as a new photo. The batch must take the photo
 * before anything else happens: 404 when it is not this person's open batch (start a new one), 409 when it already
 * took 30 different photos (20 on the screen, 10 retakes), 429 when this photo was already read 3 times. A refusal keeps no photo and costs
 * nothing. Without `sessionId` everything is as before.
 */
export const POST = authed(async ({ request, ctx, receivedAt }) => {
  const timeLeftMs = labelTimeLeft(receivedAt);
  const form = await readForm(request);
  const photo = await bytesOf(form.get("photo"));
  if (!photo) throw new DomainError("VALIDATION");
  const side = String(form.get("side") ?? "front");
  if (!IMAGE_SIDES.includes(side as ImageSide)) throw new DomainError("VALIDATION");
  const sessionId = uuidField(form, "sessionId");
  const item = uuidField(form, "sessionItem");
  const thumb = await bytesOf(form.get("thumb"));
  const services = servicesFor(ctx);
  return services.scanSessions.reading(sessionId ? { sessionId, item } : null, async (mark) => {
    await services.limiter.enforce(LIMITS.uploads);
    return services.scans.scan({
      side: side as ImageSide,
      photo,
      thumb,
      blurColor: typeof form.get("blurColor") === "string" ? String(form.get("blurColor")) : null,
      labelText: labelTextOf(form),
      onPath: mark,
      timeLeftMs,
    });
  });
});
