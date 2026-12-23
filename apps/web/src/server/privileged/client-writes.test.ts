import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@/server/context";
import { createRateLimitRepository } from "@/server/ratelimit/repository";
import { createPushRepository } from "@/server/push/repository";
import { sendPush } from "@/server/push/send";
import { uploadProcessedImage } from "./processed-images";
import { verifiedCellarWrites } from "./cellar-writes";

const { rpc, upload, upsert, sendNotification, service } = vi.hoisted(() => {
  const rpc = vi.fn();
  const upload = vi.fn();
  const upsert = vi.fn();
  const sendNotification = vi.fn();
  const service = vi.fn(() => ({
    rpc,
    from: () => ({ upsert }),
    storage: { from: () => ({ upload }) },
  }));
  return { rpc, upload, upsert, sendNotification, service };
});
vi.mock("./client", () => ({ createServiceClient: service }));
vi.mock("web-push", () => ({ default: { sendNotification } }));

const userId = "aaaaaaaa-0000-4000-8000-000000000001";
const home = "bbbbbbbb-0000-4000-8000-000000000002";
const image = "cccccccc-0000-4000-8000-000000000003";
function session(member: boolean) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: member ? { user_id: userId } : null, error: null }),
  };
  const ctx = { userId, db: { from: () => query } } as unknown as RequestContext;
  return { ctx, query };
}

beforeEach(() => {
  vi.clearAllMocks();
  upload.mockResolvedValue({ error: null });
  upsert.mockResolvedValue({ error: null });
  rpc.mockResolvedValue({ error: null, data: true });
});

describe("server writes for a verified session", () => {
  it("only sends the plan override on scans, and never a window", async () => {
    const repo = createRateLimitRepository(userId);
    await repo.consume("uploads", 60, 3600);
    await repo.consume("scans", 71, 3600);
    expect(rpc.mock.calls).toEqual([
      ["consume_app_rate_limit", { p_user: userId, p_bucket: "uploads" }],
      ["consume_app_rate_limit", { p_user: userId, p_bucket: "scans", p_scan_limit: 71 }],
    ]);
  });

  it("asks when to go on with the same budget as the spend, and says null without the database step", async () => {
    const repo = createRateLimitRepository(userId);
    rpc.mockResolvedValueOnce({ error: null, data: 900 });
    expect(await repo.retryAfter("uploads", 500, 3600)).toBe(900);
    rpc.mockResolvedValueOnce({ error: null, data: 12 });
    expect(await repo.retryAfter("scans", 71, 3600)).toBe(12);
    expect(rpc.mock.calls).toEqual([
      ["app_rate_limit_retry_after", { p_user: userId, p_bucket: "uploads" }],
      ["app_rate_limit_retry_after", { p_user: userId, p_bucket: "scans", p_scan_limit: 71 }],
    ]);
    for (const code of ["PGRST202", "42883"]) {
      rpc.mockResolvedValueOnce({ error: { code, message: "missing" }, data: null });
      expect(await repo.retryAfter("scans", 71, 3600)).toBeNull();
    }
    rpc.mockResolvedValueOnce({ error: null, data: -1 });
    expect(await repo.retryAfter("scans", 71, 3600)).toBeNull();
  });

  it("checks the household and session before storing a new JPEG", async () => {
    const { ctx, query } = session(true);
    const bytes = new Uint8Array([1]);
    const path = home + "/" + image + "/photo.jpg";
    await uploadProcessedImage(ctx, "bottle-images", path, bytes);
    expect(query.eq.mock.calls).toEqual([
      ["household_id", home],
      ["user_id", userId],
    ]);
    expect(upload).toHaveBeenCalledWith(path, bytes, { contentType: "image/jpeg", upsert: false });
    await uploadProcessedImage(ctx, "user-avatars", userId + "/" + image + ".jpg", bytes);
    await uploadProcessedImage(
      ctx,
      "bottle-images",
      home + "/" + image + "/texture-" + image + ".jpg",
      bytes,
    );
    expect(upload).toHaveBeenCalledTimes(3);
  });

  it("rejects unverified scope and unexpected image folders before writing", async () => {
    const { ctx } = session(false);
    const bytes = new Uint8Array();
    for (const [bucket, path] of [
      ["bottle-images", home + "/" + image + "/photo.jpg"],
      ["bottle-images", home + "/../photo.jpg"],
      ["user-avatars", home + "/" + image + ".jpg"],
    ] as const) {
      await expect(uploadProcessedImage(ctx, bucket, path, bytes)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
    expect(service).not.toHaveBeenCalled();
  });

  it("requires current membership for every gated cellar operation and a legacy resize", async () => {
    const { ctx } = session(false);
    const { smart, updateStorage } = verifiedCellarWrites(ctx);
    for (const write of [
      () => smart.saveLayout(home, "place", {} as never, "revision"),
      () => smart.moveBottle(home, "bottle", null, null),
      () => smart.swapBottles(home, {} as never, {} as never),
      () => updateStorage(home, "place", { rows: 4 }),
    ])
      await expect(write()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(service).not.toHaveBeenCalled();
  });

  it("passes the verified household and revision to the writer", async () => {
    const { ctx, query } = session(true);
    rpc.mockResolvedValueOnce({ error: null, data: "saved" });
    const layout = { template: "rack_classic", zones: [] } as never;
    await verifiedCellarWrites(ctx).smart.saveLayout(home, "place", layout, "revision");
    expect(query.eq.mock.calls).toEqual([
      ["household_id", home],
      ["user_id", userId],
    ]);
    expect(rpc).toHaveBeenCalledWith(
      "save_storage_layout_v2",
      expect.objectContaining({
        p_household: home,
        p_location: "place",
        p_expected_updated_at: "revision",
      }),
    );
  });
});

describe("push registration and delivery", () => {
  const keys = { p256dh: "k".repeat(87), auth: "a".repeat(22) };
  const env = { subject: "mailto:test@example.test", publicKey: "test", privateKey: "test" };
  const message = { title: "title", body: "body", url: "/", tag: "tag" };
  const repo = createPushRepository(session(true).ctx.db, userId);

  it.each([
    "web.push.apple.com/device",
    "updates.push.services.mozilla.com/wpush/v2/device",
    "fcm.googleapis.com/fcm/send/a:b",
    "fcm.googleapis.com/wp/a:b",
    "wns2-test.notify.windows.com/w/?token=dev",
  ])("registers %s only for the session user", async (path) => {
    const endpoint = "https://" + path;
    await repo.add({ endpoint, keys });
    expect(upsert).toHaveBeenCalledWith(
      { user_id: userId, endpoint, ...keys, active: true },
      { onConflict: "user_id,endpoint" },
    );
    expect(await sendPush(env, { endpoint, ...keys }, message)).toBe("sent");
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });
  it.each([
    "https://push.example/device",
    "http://web.push.apple.com/device",
    "https://web.push.apple.com.example/device",
    "https://web.push.apple.com:444/device",
    "https://web.push.apple.com@example.test/device",
    "https://fcm.googleapis.com/other/device",
    "https://web.push.apple.com/../device",
    "https://fcm.googleapis.com/fcm/send/./device",
    "https://web.push.apple.com/device/..",
    "https://fcm.googleapis.com/wp/%2e%2E/device",
  ])("refuses unsupported endpoints at both boundaries (%s)", async (endpoint) => {
    await expect(repo.add({ endpoint, keys })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await sendPush(env, { endpoint, ...keys }, message)).toBe("failed");
    expect(upsert).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("a device beyond the account's allowance is a final conflict", async () => {
    upsert.mockResolvedValueOnce({ error: { code: "23514", message: "push_device_limit" } });
    await expect(
      repo.add({ endpoint: "https://web.push.apple.com/eleventh", keys }),
    ).rejects.toMatchObject({ code: "CONFLICT", retryable: false });
  });
});
