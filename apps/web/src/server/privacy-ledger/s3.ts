import "server-only";
import { createHash } from "node:crypto";
import { AwsClient } from "aws4fetch";
import { decodeXmlText, type ListedObject } from "@cellr/domain";

/**
 * The ledger store: the app's side of an S3 bucket with Object Lock. The app's role may only PutObject (always with
 * If-None-Match, which the bucket policy requires), ListBucket, and GetObject on seals; it can never read a record
 * back, overwrite or delete one. Plain SigV4 over fetch (aws4fetch): no SDK.
 *
 * Credentials: on Vercel, the deployment's OIDC token is exchanged for a short-lived session of the write role
 * (STS AssumeRoleWithWebIdentity, nothing long-lived in Vercel). Locally and in CI: MinIO with test keys.
 */

export interface Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** ms since epoch */
  expiresAt?: number;
}
export type CredentialSource = () => Promise<Credentials>;

export interface LedgerStore {
  /** Writes once. An object already there with the same bytes is success (a retry); different bytes are an error. */
  putIfAbsent(key: string, body: string): Promise<"created" | "existed">;
  list(
    prefix: string,
    options?: { delimiter?: string },
  ): Promise<{ objects: ListedObject[]; prefixes: string[] }>;
  /** Seals only: the app's role may read nothing else. */
  get(key: string): Promise<string | null>;
}

export class LedgerStoreError extends Error {
  constructor(
    readonly reason: "timeout" | "unreachable" | "denied" | "conflict" | "http" | "credentials",
    readonly status: number | null = null,
  ) {
    super(`ledger store: ${reason}${status ? ` (${status})` : ""}`);
    this.name = "LedgerStoreError";
  }
}

// ---- Credentials ---------------------------------------------------------------------------------------------------

const REQUEST_CONTEXT = Symbol.for("@vercel/request-context");

/**
 * The Vercel OIDC token: the request's x-vercel-oidc-token header (functions), or VERCEL_OIDC_TOKEN (builds and
 * `vercel env pull`, passed in as `fromEnv`). The same lookup @vercel/oidc makes; done here so no package is needed
 * for eight lines.
 */
export function vercelOidcToken(fromEnv: string | null = null): string | null {
  const store = (
    globalThis as Record<symbol, { get?: () => { headers?: Record<string, string> } } | undefined>
  )[REQUEST_CONTEXT];
  return store?.get?.()?.headers?.["x-vercel-oidc-token"] ?? fromEnv ?? null;
}

const xmlText = (xml: string, tag: string): string | null => {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? decodeXml(m[1]!) : null;
};
const decodeXml = decodeXmlText;

/** STS AssumeRoleWithWebIdentity with the deployment's OIDC token; cached until five minutes before it expires. */
export function oidcCredentials(opts: {
  roleArn: string;
  region: string;
  fetch: typeof fetch;
  token?: () => string | null;
  now?: () => number;
  timeoutMs?: number;
}): CredentialSource {
  let cached: Credentials | null = null;
  const now = opts.now ?? Date.now;
  return async () => {
    if (cached?.expiresAt && cached.expiresAt - 300_000 > now()) return cached;
    const token = (opts.token ?? (() => vercelOidcToken()))();
    if (!token) throw new LedgerStoreError("credentials");
    const body = new URLSearchParams({
      Action: "AssumeRoleWithWebIdentity",
      Version: "2011-06-15",
      RoleArn: opts.roleArn,
      RoleSessionName: "cellr-privacy-ledger",
      WebIdentityToken: token,
      DurationSeconds: "900",
    });
    let res: Response;
    try {
      // the regional STS endpoint: built at run time from the configured region
      res = await opts.fetch(`https://sts.${opts.region}.amazonaws.com/`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/xml" },
        body,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 3000),
        redirect: "error",
      });
    } catch {
      throw new LedgerStoreError("credentials");
    }
    const xml = await res.text();
    const accessKeyId = xmlText(xml, "AccessKeyId");
    const secretAccessKey = xmlText(xml, "SecretAccessKey");
    const sessionToken = xmlText(xml, "SessionToken");
    const expiration = xmlText(xml, "Expiration");
    if (!res.ok || !accessKeyId || !secretAccessKey || !sessionToken)
      throw new LedgerStoreError("credentials", res.status);
    cached = {
      accessKeyId,
      secretAccessKey,
      sessionToken,
      expiresAt: expiration ? Date.parse(expiration) : now() + 600_000,
    };
    return cached;
  };
}

export const staticCredentials =
  (c: { accessKeyId: string; secretAccessKey: string }): CredentialSource =>
  async () =>
    c;

// ---- The store -------------------------------------------------------------------------------------------------------

export function md5Hex(body: string): string {
  return createHash("md5").update(body).digest("hex");
}

export function createS3Store(opts: {
  bucket: string;
  region: string;
  /** Path-style endpoint (MinIO). Without one: AWS virtual-hosted style, built at run time from bucket and region. */
  endpoint: string | null;
  credentials: CredentialSource;
  fetch: typeof fetch;
  timeoutMs: number;
}): LedgerStore {
  const base = opts.endpoint
    ? `${opts.endpoint.replace(/\/+$/, "")}/${opts.bucket}`
    : `https://${opts.bucket}.s3.${opts.region}.amazonaws.com`;
  const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");

  async function send(
    url: string,
    init: RequestInit & { headers?: Record<string, string> },
  ): Promise<Response> {
    let creds: Credentials;
    try {
      creds = await opts.credentials();
    } catch (e) {
      throw e instanceof LedgerStoreError ? e : new LedgerStoreError("credentials");
    }
    const client = new AwsClient({
      accessKeyId: creds.accessKeyId,
      secretAccessKey: creds.secretAccessKey,
      ...(creds.sessionToken ? { sessionToken: creds.sessionToken } : {}),
      service: "s3",
      region: opts.region,
      retries: 0,
    });
    try {
      const signed = await client.sign(url, init);
      // Sent with the original string body, not the signed Request's stream: a streamed body goes out chunked,
      // without Content-Length, and S3 refuses that with 411 (it did under Next's fetch).
      return await opts.fetch(signed.url, {
        method: signed.method,
        headers: signed.headers,
        ...(init.body !== undefined ? { body: init.body } : {}),
        signal: AbortSignal.timeout(opts.timeoutMs),
        // a signed request is never followed anywhere else
        redirect: "error",
      });
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      throw new LedgerStoreError(
        name === "TimeoutError" || name === "AbortError" ? "timeout" : "unreachable",
      );
    }
  }

  const failed = async (res: Response): Promise<never> => {
    await res.body?.cancel().catch(() => {});
    throw new LedgerStoreError(res.status === 403 ? "denied" : "http", res.status);
  };

  async function list(prefix: string, o: { delimiter?: string } = {}) {
    const objects: ListedObject[] = [];
    const prefixes: string[] = [];
    let token: string | null = null;
    for (let page = 0; page < 1000; page++) {
      const q = new URLSearchParams({ "list-type": "2", prefix });
      if (o.delimiter) q.set("delimiter", o.delimiter);
      if (token) q.set("continuation-token", token);
      const res = await send(`${base}/?${q}`, { method: "GET" });
      if (!res.ok) await failed(res);
      const xml = await res.text();
      for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const key = xmlText(m[1]!, "Key");
        const etag = xmlText(m[1]!, "ETag");
        if (key !== null) objects.push({ key, etag: (etag ?? "").replace(/"/g, "") });
      }
      for (const m of xml.matchAll(/<CommonPrefixes>([\s\S]*?)<\/CommonPrefixes>/g)) {
        const p = xmlText(m[1]!, "Prefix");
        if (p !== null) prefixes.push(p);
      }
      token = xmlText(xml, "IsTruncated") === "true" ? xmlText(xml, "NextContinuationToken") : null;
      if (!token) break;
    }
    return { objects, prefixes };
  }

  return {
    list,
    async putIfAbsent(key, body) {
      const md5 = createHash("md5").update(body).digest();
      const res = await send(`${base}/${encodeKey(key)}`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "content-md5": md5.toString("base64"),
          "if-none-match": "*",
        },
        body,
      });
      if (res.ok) {
        await res.body?.cancel().catch(() => {});
        return "created";
      }
      if (res.status === 412) {
        await res.body?.cancel().catch(() => {});
        // the same bytes already there (a retry, or two relays at once) is success; anything else is a conflict
        const { objects } = await list(key);
        const found = objects.find((x) => x.key === key);
        if (found && found.etag === md5.toString("hex")) return "existed";
        throw new LedgerStoreError("conflict", 412);
      }
      return failed(res);
    },
    async get(key) {
      const res = await send(`${base}/${encodeKey(key)}`, { method: "GET" });
      if (res.status === 404) {
        await res.body?.cancel().catch(() => {});
        return null;
      }
      if (!res.ok) await failed(res);
      return res.text();
    },
  };
}
