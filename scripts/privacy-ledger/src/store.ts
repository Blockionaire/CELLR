import { createHash } from "node:crypto";
import { AwsClient } from "aws4fetch";
import { decodeXmlText, type StoredObject } from "@cellr/domain";

/**
 * The restore side's view of the ledger bucket, as the OWNER's read role sees it (MFA, used only for a restore): every
 * version of every object (ListObjectVersions), the newest body of each, and the one write it may make: an operator's
 * resolution (write-once, If-None-Match). Credentials are the standard AWS environment variables of that role's
 * session (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_SESSION_TOKEN); never arguments, never printed.
 */

export interface LedgerLocation {
  bucket: string;
  region: string;
  /** S3-compatible endpoint for tests (MinIO). Without it: AWS, virtual-hosted style. */
  endpoint: string | null;
}

export interface VersionEntry {
  key: string;
  versionId: string;
  etag: string;
  isLatest: boolean;
  deleteMarker: boolean;
}

export class StoreError extends Error {
  constructor(readonly reason: string) {
    super(`ledger bucket: ${reason}`);
    this.name = "StoreError";
  }
}

const decode = decodeXmlText;
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? decode(m[1]!) : null;
};
const blocks = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "g"))].map((m) => m[1]!);

export function credentialsFromEnv(env: Record<string, string | undefined> = process.env) {
  const accessKeyId = env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY?.trim();
  if (!accessKeyId || !secretAccessKey)
    throw new StoreError(
      "no credentials (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY of the read role's session)",
    );
  const sessionToken = env.AWS_SESSION_TOKEN?.trim();
  return { accessKeyId, secretAccessKey, ...(sessionToken ? { sessionToken } : {}) };
}

export function createReadStore(
  loc: LedgerLocation,
  creds: { accessKeyId: string; secretAccessKey: string; sessionToken?: string },
  fetchImpl: typeof fetch = fetch,
) {
  const aws = new AwsClient({ ...creds, service: "s3", region: loc.region, retries: 0 });
  const base = loc.endpoint
    ? `${loc.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(loc.bucket)}`
    : `https://${loc.bucket}.s3.${loc.region}.amazonaws.com`;
  const keyUrl = (key: string) => `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;

  async function send(url: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
    let res: Response;
    try {
      const signed = await aws.sign(url, { ...init, headers: init.headers ?? {} });
      res = await fetchImpl(signed, { signal: AbortSignal.timeout(15_000), redirect: "error" });
    } catch {
      throw new StoreError("unreachable");
    }
    return res;
  }

  return {
    /** Every version and delete marker under the prefix (paged). */
    async listVersions(prefix: string): Promise<VersionEntry[]> {
      const out: VersionEntry[] = [];
      let keyMarker: string | null = null;
      let versionMarker: string | null = null;
      for (let page = 0; page < 10_000; page++) {
        const q = new URLSearchParams({ versions: "", prefix, "max-keys": "1000" });
        if (keyMarker) q.set("key-marker", keyMarker);
        if (versionMarker) q.set("version-id-marker", versionMarker);
        const res = await send(`${base}/?${q.toString().replace("versions=", "versions")}`);
        const xml = await res.text();
        if (!res.ok) throw new StoreError(res.status === 403 ? "denied" : `http_${res.status}`);
        for (const v of blocks(xml, "Version"))
          out.push({
            key: tag(v, "Key") ?? "",
            versionId: tag(v, "VersionId") ?? "",
            etag: (tag(v, "ETag") ?? "").replace(/"/g, ""),
            isLatest: tag(v, "IsLatest") === "true",
            deleteMarker: false,
          });
        for (const d of blocks(xml, "DeleteMarker"))
          out.push({
            key: tag(d, "Key") ?? "",
            versionId: tag(d, "VersionId") ?? "",
            etag: "",
            isLatest: tag(d, "IsLatest") === "true",
            deleteMarker: true,
          });
        if (tag(xml, "IsTruncated") !== "true") return out;
        keyMarker = tag(xml, "NextKeyMarker");
        versionMarker = tag(xml, "NextVersionIdMarker");
      }
      throw new StoreError("listing does not end");
    },
    async get(key: string, versionId?: string): Promise<string | null> {
      const res = await send(
        versionId ? `${keyUrl(key)}?versionId=${encodeURIComponent(versionId)}` : keyUrl(key),
      );
      if (res.status === 404) return null;
      if (!res.ok) throw new StoreError(res.status === 403 ? "denied" : `http_${res.status}`);
      return res.text();
    },
    /** Write-once: an existing object is never replaced. */
    async putIfAbsent(key: string, body: string): Promise<"created" | "existed"> {
      const md5 = createHash("md5").update(body).digest("base64");
      const res = await send(keyUrl(key), {
        method: "PUT",
        body,
        headers: { "content-type": "application/json", "content-md5": md5, "if-none-match": "*" },
      });
      if (res.status === 412) return "existed";
      if (!res.ok) throw new StoreError(res.status === 403 ? "denied" : `http_${res.status}`);
      return "created";
    },
  };
}
export type ReadStore = ReturnType<typeof createReadStore>;

/**
 * The whole ledger as the audit needs it: one entry per key with its version and delete-marker counts and the body of
 * its newest version (null when that cannot be read). A failure to list is thrown (unreadable: fail closed).
 */
export async function loadLedger(store: ReadStore, concurrency = 16): Promise<StoredObject[]> {
  const versions = await store.listVersions("v1/");
  const byKey = new Map<string, VersionEntry[]>();
  for (const v of versions) byKey.set(v.key, [...(byKey.get(v.key) ?? []), v]);
  const keys = [...byKey.keys()].sort();
  const out: StoredObject[] = new Array(keys.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, keys.length) }, async () => {
      while (next < keys.length) {
        const i = next++;
        const key = keys[i]!;
        const list = byKey.get(key)!;
        const live = list.filter((v) => !v.deleteMarker);
        // the newest real version, also under a delete marker (which the audit then reports)
        const latest = list.find((v) => v.isLatest && !v.deleteMarker) ?? live[0] ?? null;
        let body: string | null = null;
        if (latest) body = await store.get(key, latest.versionId).catch(() => null);
        out[i] = {
          key,
          etag: latest?.etag ?? "",
          versions: live.length,
          deleteMarkers: list.length - live.length,
          body,
        };
      }
    }),
  );
  return out;
}
