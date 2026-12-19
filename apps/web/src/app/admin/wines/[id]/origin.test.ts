import { beforeEach, describe, expect, it, vi } from "vitest";

// The admin upload forms act on the admin's cookie session: a bearer header is not what they act on, so it must never
// exempt them from the origin check. A cross-site page that could send one would otherwise upload in the admin's name.
const admin = vi.hoisted(() => ({
  getAdminSession: vi.fn(async () => ({ userId: "admin-1" })),
  adminUploadBottleArt: vi.fn(async () => ({ ok: true as const })),
  adminUploadCatalogLabel: vi.fn(async () => ({ ok: true as const })),
}));
vi.mock("@/server/admin/service", () => admin);

const WINE = "8b0a5c5e-2f0e-4c1e-9d55-6f2d3a1b7c90";
const forms = {
  art: {
    POST: (await import("./art/route")).POST,
    fields: (f: FormData) => f.set("picture", new File([new Uint8Array(64)], "art.png")),
    acts: admin.adminUploadBottleArt,
  },
  labels: {
    POST: (await import("./labels/route")).POST,
    fields: (f: FormData) => {
      f.set("label", new File([new Uint8Array(64)], "label.png"));
      f.set("side", "front");
      f.set("source", "Producer press kit");
    },
    acts: admin.adminUploadCatalogLabel,
  },
};

/** A real multipart upload, with the size declared as a browser declares it, so it would reach the upload. */
async function upload(name: keyof typeof forms, headers: Record<string, string>) {
  const form = new FormData();
  forms[name].fields(form);
  const encoded = new Request("https://cellr.test/", { method: "POST", body: form });
  const body = new Uint8Array(await encoded.arrayBuffer());
  return forms[name].POST(
    new Request(`https://cellr.test/admin/wines/${WINE}/${name}`, {
      method: "POST",
      headers: {
        host: "cellr.test",
        "content-type": encoded.headers.get("content-type") ?? "",
        "content-length": String(body.byteLength),
        ...headers,
      },
      body,
    }),
    { params: Promise.resolve({ id: WINE }) },
  );
}

describe("admin upload forms: a bearer header never exempts them from the origin check", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(Object.keys(forms) as (keyof typeof forms)[])(
    "%s refuses a cross-site post that carries a well-formed bearer, and uploads nothing",
    async (name) => {
      for (const authorization of ["Bearer x", "Bearer abc.def.ghi"]) {
        const res = await upload(name, { authorization, origin: "https://evil.test" });
        expect(res.status, authorization).toBe(403);
      }
      expect((await upload(name, { authorization: "Bearer x" })).status).toBe(403);
      expect(forms[name].acts).not.toHaveBeenCalled();
    },
  );

  it.each(Object.keys(forms) as (keyof typeof forms)[])(
    "%s still takes the admin's own post (the post above was refused for its origin alone)",
    async (name) => {
      const res = await upload(name, { origin: "https://cellr.test" });
      expect(res.status).toBe(303);
      expect(forms[name].acts).toHaveBeenCalledTimes(1);
    },
  );
});
