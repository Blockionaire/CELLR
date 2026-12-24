// A tiny stand-in for the parts of Supabase that CELLR talks to, so the whole app can run end to end
// without Docker:
//
//   REAL      Postgres (our migrations) and PostgREST (the same REST layer Supabase runs)
//   FAKE      GoTrue (Auth): email one-time codes and ES256-signed sessions, plus Supabase's gateway
//             behaviour (publishable key → anon role, service key → service_role)
//
//   FAKE      An OpenAI-compatible chat endpoint (/openai/v1): tests program what it answers for a picture of a
//             given size via /__test/openai, and read back what it was asked via /__test/openai/calls
//   FAKE      Web Push (push-receiver.mjs, https): read back what was pushed via /__test/push/calls
//   FAKE      Storage: the real `storage.objects` policies from our migrations decide who may read, write
//             and delete (each call runs in a transaction AS the caller), the bytes live in memory
//   FAKE      Outages, for the health probes (System Intelligence sprint 2): POST /__test/outage makes Auth,
//             Storage or the REST API answer an error, or answer slowly, to requests marked as a probe
//             (x-cellr-probe: 1) only, so the rest of the suite keeps a working backend; DELETE clears it
// It is a test fixture, not a security boundary: it binds to localhost and exposes /__test/* helpers.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import pg from "pg";

const json = (res, status, body, headers = {}) => {
  const payload = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
    ...headers,
  });
  res.end(payload);
};
const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
const readJson = async (req) => {
  const buf = await readBody(req);
  try {
    return buf.length ? JSON.parse(buf.toString("utf8")) : {};
  } catch {
    return {};
  }
};

/** Keys are generated first because PostgREST needs the public JWKS before it starts. */
export function createSigningKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = {
    ...publicKey.export({ format: "jwk" }),
    kid: "local-stack",
    alg: "ES256",
    use: "sig",
  };
  return { privateKey, jwks: { keys: [jwk] }, kid: jwk.kid };
}

/**
 * The database is on this machine: every host the URL names is localhost, a loopback address or a local socket.
 *
 * pg connects to the `host` parameter when there is one (the last one, when it is repeated), else to the host of
 * the address. So each of them must be local, whichever pg takes; and a URL that names no host at all is refused,
 * since pg would then take PGHOST or its own default, which this cannot see.
 */
export function isLocalDatabase(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const local = (host) =>
    host === "localhost" || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host);
  const params = parsed.searchParams.getAll("host");
  if (params.length === 0 && parsed.hostname === "") return false;
  // a host parameter: a socket path, or a local name (an empty one, or a list of hosts, is neither)
  if (!params.every((host) => host.startsWith("/") || local(host))) return false;
  return parsed.hostname === "" || local(parsed.hostname);
}

export async function startMockSupabase({
  port,
  push,
  pgUrl,
  postgrestUrl,
  publishableKey,
  serviceKey,
  keys,
  aiConsentOnSignIn = false,
}) {
  // Consent written for people who never gave it is for the throwaway database of the local stack only: never a
  // database on another machine (a hosted one), whatever the environment says.
  if (aiConsentOnSignIn && !isLocalDatabase(pgUrl))
    throw new Error("aiConsentOnSignIn needs the local stack's own database (localhost)");
  const base = `http://localhost:${port}`;
  const db = new pg.Pool({ connectionString: pgUrl, max: 4 });
  const codes = new Map(); // email → { code, expires }
  const refresh = new Map(); // refresh token → { userId, sessionId, signedInAt }
  const spentChecks = new Set(); // robot-check tokens already used (addresses that start with "robotcheck-")
  const links = new Map(); // hashed token (from an admin-made sign-in link) → email
  const b64 = (v) =>
    Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

  function sign(claims, ttl = 3600) {
    const now = Math.floor(Date.now() / 1000);
    const header = b64({ alg: "ES256", typ: "JWT", kid: keys.kid });
    const payload = b64({
      iss: `${base}/auth/v1`,
      aud: "authenticated",
      iat: now,
      exp: now + ttl,
      ...claims,
    });
    const sig = crypto.sign("sha256", Buffer.from(`${header}.${payload}`), {
      key: keys.privateKey,
      dsaEncoding: "ieee-p1363",
    });
    return `${header}.${payload}.${sig.toString("base64url")}`;
  }

  async function findUser(email) {
    const { rows } = await db.query(
      "select id, email from auth.users where lower(email) = lower($1)",
      [email],
    );
    return rows[0] ?? null;
  }

  /**
   * The end-to-end suite (playwright.config.ts) asks for it: everyone it signs in has allowed the AI for both purposes
   * (migration 0082), as every person could use it before consent was asked, so the specs of AI features keep testing
   * those features. At a sign-in, and only for a purpose the person has no record of: a spec that withdraws keeps its
   * answer (a spec that tests the question itself withdraws first, or deletes the row after the sign-in). The versions are the ones of
   * the texts the app shows (apps/web/messages/en.json, `aiConsent.<purpose>.version`; src/i18n/messages.test.ts
   * holds them equal to the server's). Off for local development and the demonstration, which ask like production.
   */
  const consentVersions = aiConsentOnSignIn
    ? Object.entries(
        JSON.parse(
          fs.readFileSync(new URL("../../apps/web/messages/en.json", import.meta.url), "utf8"),
        ).aiConsent,
      ).flatMap(([purpose, text]) =>
        typeof text === "object" && text?.version ? [[purpose, text.version]] : [],
      )
    : [];
  async function allowAi(user) {
    if (!user) return;
    for (const [purpose, version] of consentVersions)
      await db
        .query(
          "insert into public.ai_consents (user_id, purpose, text_version, given_at) values ($1, $2, $3, now()) on conflict do nothing",
          [user.id, purpose, version],
        )
        .catch(() => {}); // a database without 0082: nothing to allow
  }

  // As GoTrue: a sign-in starts a session (auth.sessions, which migration 0083's PIN change checks); a refresh keeps it.
  async function signIn(user) {
    const session = sessionFor(user);
    const sessionId = refresh.get(session.refresh_token).sessionId;
    await db.query("insert into auth.sessions (id, user_id) values ($1, $2)", [sessionId, user.id]);
    return session;
  }

  // As GoTrue: a code and a magic-link token both sign in as "otp" (amr); a refresh keeps the session id and that time.
  function sessionFor(user, kept = null) {
    const now = Math.floor(Date.now() / 1000);
    const sessionId = kept?.sessionId ?? crypto.randomUUID();
    const signedInAt = kept?.signedInAt ?? now;
    const access = sign({
      sub: user.id,
      email: user.email,
      role: "authenticated",
      session_id: sessionId,
      amr: [{ method: "otp", timestamp: signedInAt }],
      aal: "aal1",
      is_anonymous: false,
    });
    const refreshToken = crypto.randomBytes(12).toString("base64url");
    refresh.set(refreshToken, { userId: user.id, sessionId, signedInAt });
    return {
      access_token: access,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: refreshToken,
      user: {
        id: user.id,
        aud: "authenticated",
        role: "authenticated",
        email: user.email,
        email_confirmed_at: new Date().toISOString(),
        phone: "",
        app_metadata: { provider: "email", providers: ["email"] },
        user_metadata: {},
        identities: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    };
  }

  const goTrueError = (res, status, error_code, msg) =>
    json(res, status, { code: status, error_code, msg });

  async function handleAuth(req, res, url) {
    const path = url.pathname.replace(/^\/auth\/v1/, "");
    if (req.method === "GET" && path === "/.well-known/jwks.json") return json(res, 200, keys.jwks);
    // GoTrue's own health endpoint, as Supabase serves it behind the gateway (an apikey is required there)
    if (req.method === "GET" && path === "/health") {
      if (!req.headers.apikey) return json(res, 401, { message: "No API key found in request" });
      return json(res, 200, { version: "local-stack", name: "GoTrue", description: "mock" });
    }

    if (req.method === "POST" && path === "/otp") {
      const body = await readJson(req);
      const email = String(body.email ?? "")
        .trim()
        .toLowerCase();
      if (!email) return goTrueError(res, 422, "validation_failed", "Email is required");
      // GoTrue with its CAPTCHA setting on, for these addresses only (e2e/robot-check.spec.ts): a token is good once.
      if (email.startsWith("robotcheck-")) {
        const token = String(body.gotrue_meta_security?.captcha_token ?? "");
        const why = !token.startsWith("good-")
          ? "no captcha response found in request"
          : spentChecks.has(token)
            ? "timeout-or-duplicate"
            : null;
        if (why)
          return goTrueError(
            res,
            400,
            "captcha_failed",
            `captcha protection: request disallowed (${why})`,
          );
        spentChecks.add(token);
      }
      if (!(await findUser(email))) {
        if (body.create_user === false)
          return goTrueError(res, 422, "otp_disabled", "Signups not allowed for otp");
        try {
          await db.query("insert into auth.users (id, email) values (gen_random_uuid(), $1)", [
            email,
          ]); // fires our sign-up gate
        } catch {
          return goTrueError(res, 500, "unexpected_failure", "Database error saving new user");
        }
      }
      // The demonstration environment (scripts/demo, Smart Cellar 3D sprint 6) may fix the code for its own synthetic
      // addresses only, so the person reviewing the demo can sign in without reading this fixture's helpers. Never for
      // any other address, and only when the demo start script asks for it (this fixture binds to localhost anyway).
      const fixed =
        process.env.DEMO_FIXED_OTP &&
        /^\d{6,8}$/.test(process.env.DEMO_FIXED_OTP) &&
        email.endsWith("@demo.cellr.test")
          ? process.env.DEMO_FIXED_OTP
          : null;
      const code = fixed ?? String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
      codes.set(email, { code, expires: Date.now() + 15 * 60_000 });
      return json(res, 200, {});
    }

    if (req.method === "POST" && path === "/verify") {
      const body = await readJson(req);
      // A one-time token from an admin-made sign-in link (what the server does after a right PIN).
      if (body.token_hash) {
        const email = links.get(String(body.token_hash));
        if (!email || !["magiclink", "email"].includes(body.type))
          return goTrueError(res, 403, "otp_expired", "Email link is invalid or has expired");
        links.delete(String(body.token_hash)); // single use
        const linked = await findUser(email);
        await allowAi(linked);
        return json(res, 200, await signIn(linked));
      }
      const email = String(body.email ?? "")
        .trim()
        .toLowerCase();
      const entry = codes.get(email);
      if (!entry || entry.expires < Date.now() || entry.code !== String(body.token ?? "")) {
        return goTrueError(res, 403, "otp_expired", "Token has expired or is invalid");
      }
      codes.delete(email); // single use
      const user = await findUser(email);
      await allowAi(user);
      return json(res, 200, await signIn(user));
    }

    if (req.method === "POST" && path === "/token") {
      const body = await readJson(req);
      const kept = refresh.get(body.refresh_token);
      if (!kept) return goTrueError(res, 400, "refresh_token_not_found", "Invalid Refresh Token");
      refresh.delete(body.refresh_token);
      const { rows } = await db.query("select id, email from auth.users where id = $1", [
        kept.userId,
      ]);
      return json(res, 200, sessionFor(rows[0], kept));
    }

    // Making a sign-in link without sending it: an admin act, like GoTrue's /admin/generate_link.
    if (req.method === "POST" && path === "/admin/generate_link") {
      const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "")?.[1];
      if (bearer !== serviceKey) return goTrueError(res, 403, "not_admin", "User not allowed");
      const body = await readJson(req);
      const user = await findUser(String(body.email ?? ""));
      if (!user || body.type !== "magiclink")
        return goTrueError(res, 404, "user_not_found", "User not found");
      const hashed = crypto.randomBytes(28).toString("hex");
      links.set(hashed, user.email);
      return json(res, 200, {
        ...sessionFor(user).user,
        action_link: `${base}/auth/v1/verify?token=${hashed}&type=magiclink`,
        email_otp: String(crypto.randomInt(0, 1_000_000)).padStart(6, "0"),
        hashed_token: hashed,
        verification_type: "magiclink",
        redirect_to: base,
      });
    }

    // Reading and deleting a sign-in are admin acts: only the service key may.
    const admin = /^\/admin\/users\/([0-9a-f-]{36})$/.exec(path);
    if (req.method === "GET" && admin) {
      const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "")?.[1];
      if (bearer !== serviceKey) return goTrueError(res, 403, "not_admin", "User not allowed");
      const { rows } = await db.query("select id, email from auth.users where id = $1", [admin[1]]);
      return rows[0]
        ? json(res, 200, sessionFor(rows[0]).user)
        : goTrueError(res, 404, "user_not_found", "User not found");
    }
    if (req.method === "DELETE" && admin) {
      const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "")?.[1];
      if (bearer !== serviceKey) return goTrueError(res, 403, "not_admin", "User not allowed");
      const result = await db.query("delete from auth.users where id = $1", [admin[1]]);
      return result.rowCount
        ? json(res, 200, {})
        : goTrueError(res, 404, "user_not_found", "User not found");
    }

    if (req.method === "POST" && path === "/logout") {
      // ends the caller's session, as GoTrue does for the local scope
      const sessionId = callerOf(req)?.claims?.session_id;
      if (sessionId) await db.query("delete from auth.sessions where id = $1", [sessionId]);
      return json(res, 204);
    }
    if (req.method === "GET" && path === "/user") {
      // As GoTrue: the user behind a valid session token we signed (still existing), else 401. The admin check
      // confirms the session this way.
      const caller = callerOf(req);
      const sub = caller?.role === "authenticated" ? caller.claims.sub : null;
      const { rows } = sub
        ? await db.query("select id, email from auth.users where id = $1", [sub])
        : { rows: [] };
      if (!rows[0])
        return json(res, 401, {
          code: 401,
          error_code: "no_authorization",
          msg: "Invalid or missing session",
        });
      return json(res, 200, sessionFor(rows[0]).user);
    }
    return goTrueError(res, 404, "not_found", `No such endpoint: ${req.method} ${path}`);
  }

  /** Supabase's gateway: publishable key → anonymous; secret key → service_role; real sessions pass through. */
  async function handleRest(req, res, url) {
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (["host", "content-length", "connection", "apikey", "accept-encoding"].includes(k))
        continue;
      headers[k] = Array.isArray(v) ? v.join(",") : v;
    }
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "")?.[1];
    if (!bearer || bearer === publishableKey) delete headers.authorization;
    else if (bearer === serviceKey)
      headers.authorization = `Bearer ${sign({ role: "service_role" }, 300)}`;

    const body = ["GET", "HEAD"].includes(req.method) ? undefined : await readBody(req);
    const target = `${postgrestUrl}${url.pathname.replace(/^\/rest\/v1/, "")}${url.search}`;
    const upstream = await fetch(target, { method: req.method, headers, body });
    const out = Buffer.from(await upstream.arrayBuffer());
    const outHeaders = {};
    upstream.headers.forEach((v, k) => {
      if (!["content-encoding", "transfer-encoding", "connection", "content-length"].includes(k))
        outHeaders[k] = v;
    });
    outHeaders["content-length"] = out.length;
    res.writeHead(upstream.status, outHeaders);
    res.end(out);
  }

  // ---- Storage ---------------------------------------------------------------------------------------------
  const publicKey = crypto.createPublicKey({ key: keys.jwks.keys[0], format: "jwk" });
  const files = new Map(); // object id → Buffer

  /** Who is calling: the service key, a session signed by us, or nobody. */
  function callerOf(req) {
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "")?.[1];
    if (bearer === serviceKey) return { role: "service_role", claims: { role: "service_role" } };
    if (!bearer) return null;
    const [h, p, sig] = bearer.split(".");
    if (!h || !p || !sig) return null;
    try {
      const ok = crypto.verify(
        "sha256",
        Buffer.from(`${h}.${p}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(sig, "base64url"),
      );
      const claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
      if (!ok || claims.exp < Date.now() / 1000) return null;
      return { role: "authenticated", claims };
    } catch {
      return null;
    }
  }

  /** Runs `work` in one transaction with the caller's role and claims, so row-level security applies. */
  async function asCaller(caller, work) {
    const client = await db.connect();
    try {
      await client.query("begin");
      await client.query(
        "select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)",
        [caller.role, JSON.stringify(caller.claims)],
      );
      const result = await work(client);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  const storageError = (res, status, error, message) =>
    json(res, status, { statusCode: String(status), error, message });

  async function handleStorage(req, res, url) {
    const caller = callerOf(req);
    if (!caller) return storageError(res, 400, "InvalidJWT", "Invalid Compact JWS");
    const path = decodeURIComponent(url.pathname.replace(/^\/storage\/v1/, ""));

    // GET /bucket: the buckets (service role only, as on Supabase)
    if (req.method === "GET" && path === "/bucket") {
      if (caller.role !== "service_role")
        return storageError(res, 403, "Unauthorized", "Only the service role lists buckets");
      const { rows } = await db.query("select id, name, public from storage.buckets order by id");
      return json(res, 200, rows);
    }

    // POST /object/{bucket}/{path}: upload (raw body, as supabase-js sends a Buffer)
    let m = /^\/object\/([^/]+)\/(.+)$/.exec(path);
    if (m && req.method === "POST") {
      const [, bucket, name] = m;
      const body = await readBody(req);
      const contentType = (req.headers["content-type"] ?? "application/octet-stream")
        .split(";")[0]
        .trim();
      const { rows } = await db.query(
        "select file_size_limit, allowed_mime_types from storage.buckets where id = $1",
        [bucket],
      );
      if (!rows[0]) return storageError(res, 404, "Bucket not found", "Bucket not found");
      if (rows[0].allowed_mime_types && !rows[0].allowed_mime_types.includes(contentType))
        return storageError(
          res,
          415,
          "invalid_mime_type",
          `mime type ${contentType} is not supported`,
        );
      if (rows[0].file_size_limit && body.length > Number(rows[0].file_size_limit))
        return storageError(
          res,
          413,
          "Payload too large",
          "The object exceeded the maximum allowed size",
        );
      try {
        const id = await asCaller(caller, async (c) => {
          const upsert = req.headers["x-upsert"] === "true";
          if (upsert)
            await c.query("delete from storage.objects where bucket_id = $1 and name = $2", [
              bucket,
              name,
            ]);
          const r = await c.query(
            "insert into storage.objects (bucket_id, name, owner, metadata) values ($1, $2, $3, $4) returning id",
            [
              bucket,
              name,
              caller.claims.sub ?? null,
              JSON.stringify({ mimetype: contentType, size: body.length }),
            ],
          );
          return r.rows[0].id;
        });
        files.set(id, body);
        return json(res, 200, { Id: id, Key: `${bucket}/${name}` });
      } catch (error) {
        if (error.code === "23505")
          return storageError(res, 409, "Duplicate", "The resource already exists");
        if (error.code === "42501")
          return storageError(
            res,
            403,
            "Unauthorized",
            "new row violates row-level security policy",
          );
        throw error;
      }
    }

    // GET /object/{bucket}/{path} (and /object/authenticated/...): download
    m = /^\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/.exec(path);
    if (m && req.method === "GET") {
      const [, bucket, name] = m;
      const found = await asCaller(
        caller,
        async (c) =>
          (
            await c.query(
              "select id, metadata from storage.objects where bucket_id = $1 and name = $2",
              [bucket, name],
            )
          ).rows[0],
      );
      const bytes = found ? files.get(found.id) : null;
      if (!found || !bytes) return storageError(res, 400, "not_found", "Object not found");
      res.writeHead(200, {
        "content-type": found.metadata?.mimetype ?? "application/octet-stream",
        "content-length": bytes.length,
      });
      return res.end(bytes);
    }

    // DELETE /object/{bucket} with { prefixes: [...] }
    m = /^\/object\/([^/]+)$/.exec(path);
    if (m && req.method === "DELETE") {
      const { prefixes = [] } = await readJson(req);
      const removed = await asCaller(
        caller,
        async (c) =>
          (
            await c.query(
              "delete from storage.objects where bucket_id = $1 and name = any($2) returning id, name",
              [m[1], prefixes],
            )
          ).rows,
      );
      for (const r of removed) files.delete(r.id);
      return json(
        res,
        200,
        removed.map((r) => ({ id: r.id, name: r.name, bucket_id: m[1] })),
      );
    }
    return storageError(res, 404, "not_found", `No such endpoint: ${req.method} ${path}`);
  }

  // ---- An OpenAI-compatible endpoint, for tests -------------------------------------------------------------
  const programmed = new Map(); // "WxH" → { status, content, delayMs, times }
  const aiCalls = [];
  const photoSerials = new Map(); // kind of photo → how many sizes of it were handed out (/__test/openai/size)

  /** Width and height of a JPEG, read from its frame header. */
  function jpegSize(bytes) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      const length = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker >= 0xc0 && marker <= 0xc2)
        return {
          height: (bytes[i + 5] << 8) | bytes[i + 6],
          width: (bytes[i + 7] << 8) | bytes[i + 8],
        };
      i += 2 + length;
    }
    return null;
  }

  async function handleOpenAi(req, res, url) {
    if (req.method === "POST" && url.pathname === "/__test/openai") {
      const {
        match,
        width,
        height,
        status = 200,
        content,
        sequence,
        delayMs = 0,
        times = 1000,
        consulted = [],
      } = await readJson(req);
      programmed.set(match ? `text:${match}` : `${width}x${height}`, {
        status,
        content,
        sequence,
        delayMs,
        times,
        consulted,
      });
      return json(res, 200, {});
    }
    if (req.method === "DELETE" && url.pathname === "/__test/openai") {
      programmed.clear();
      aiCalls.length = 0;
      return json(res, 200, {});
    }
    // A number for a photo of this kind that nobody was given before, for as long as this stack lives. A picture
    // is told apart by its size (below) and every call is remembered, so two tests must never use one size, and
    // they run side by side, in several processes, with retries, and in run after run against one stack: only
    // the stack itself can hand the sizes out. The caller turns the number into a size (e2e/photo-size.ts). It
    // only ever counts up: forgetting the answers and calls (DELETE above) does not give a number out twice.
    if (req.method === "POST" && url.pathname === "/__test/openai/size") {
      const { kind } = await readJson(req);
      if (typeof kind !== "string" || !kind) return json(res, 400, { error: "kind is required" });
      const serial = photoSerials.get(kind) ?? 0;
      photoSerials.set(kind, serial + 1);
      return json(res, 200, { serial });
    }
    if (req.method === "GET" && url.pathname === "/__test/openai/calls") {
      const size = url.searchParams.get("size");
      const match = url.searchParams.get("match");
      return json(res, 200, {
        calls: aiCalls.filter(
          (c) => (size ? c.size === size : true) && (match ? c.user.includes(match) : true),
        ),
      });
    }
    if (req.method === "POST" && url.pathname === "/openai/v1/chat/completions") {
      if (!/^Bearer sk-/.test(req.headers.authorization ?? ""))
        return json(res, 401, {
          error: { message: "Incorrect API key provided", type: "invalid_request_error" },
        });
      const body = await readJson(req);
      const image = body.messages
        ?.flatMap((m) => (Array.isArray(m.content) ? m.content : []))
        .find((part) => part.type === "image_url")?.image_url?.url;
      const bytes = image ? Buffer.from(image.split(",")[1] ?? "", "base64") : null;
      const dims = bytes ? jpegSize(bytes) : null;
      const userText = (body.messages ?? [])
        .filter((m) => m.role === "user")
        .flatMap((m) =>
          Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }],
        )
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n");
      // A picture is told apart by its size; a text-only request by words only that test uses, looked for in
      // the newest question alone (the chat so far carries earlier words along).
      const newest = userText.split("Question: ").pop() ?? userText;
      const textKey = [...programmed.keys()].find(
        (k) => k.startsWith("text:") && newest.includes(k.slice(5)),
      );
      const key = dims ? `${dims.width}x${dims.height}` : (textKey ?? "none");
      aiCalls.push({
        size: key,
        model: body.model,
        strict: body.response_format?.json_schema?.strict === true,
        system: body.messages?.[0]?.content ?? "",
        user: userText,
        images: image ? 1 : 0,
      });
      const plan = programmed.get(key);
      if (!plan || plan.times <= 0)
        return json(res, 500, { error: { message: "no answer programmed" } });
      plan.times -= 1;
      if (plan.delayMs) await new Promise((r) => setTimeout(r, plan.delayMs));
      if (plan.status !== 200)
        return json(res, plan.status, { error: { message: "programmed failure" } });
      // A sequence is answered in order: a bad answer first, then the correction, for instance.
      const answer = plan.sequence ? plan.sequence.shift() : plan.content;
      return json(res, 200, {
        id: "chatcmpl-local",
        object: "chat.completion",
        model: body.model,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: typeof answer === "string" ? answer : JSON.stringify(answer),
            },
          },
        ],
        usage: { prompt_tokens: 1500, completion_tokens: 120, total_tokens: 1620 },
      });
    }
    // The Responses API with web search (price lookups): told apart by words in the question, like chat; the
    // test also says which pages the "search" opened.
    if (req.method === "POST" && url.pathname === "/openai/v1/responses") {
      if (!/^Bearer sk-/.test(req.headers.authorization ?? ""))
        return json(res, 401, { error: { message: "Incorrect API key provided" } });
      const body = await readJson(req);
      const userText = (body.input ?? [])
        .filter((m) => m.role === "user")
        .map((m) => (typeof m.content === "string" ? m.content : ""))
        .join("\n");
      const key =
        [...programmed.keys()].find(
          (k) => k.startsWith("text:") && userText.includes(k.slice(5)),
        ) ?? "none";
      aiCalls.push({
        size: key,
        model: body.model,
        strict: body.text?.format?.strict === true,
        system: body.input?.[0]?.content ?? "",
        user: userText,
        images: 0,
        webSearch: (body.tools ?? []).some((t) => t.type === "web_search"),
      });
      const plan = programmed.get(key);
      if (!plan || plan.times <= 0)
        return json(res, 500, { error: { message: "no answer programmed" } });
      plan.times -= 1;
      if (plan.status !== 200)
        return json(res, plan.status, { error: { message: "programmed failure" } });
      const answer = plan.sequence ? plan.sequence.shift() : plan.content;
      return json(res, 200, {
        id: "resp-local",
        object: "response",
        model: body.model,
        output: [
          {
            type: "web_search_call",
            status: "completed",
            action: {
              type: "search",
              sources: (plan.consulted ?? []).map((u) => ({ type: "url", url: u })),
            },
          },
          {
            type: "message",
            role: "assistant",
            content: [
              {
                type: "output_text",
                text: typeof answer === "string" ? answer : JSON.stringify(answer),
                annotations: [],
              },
            ],
          },
        ],
        usage: { input_tokens: 8000, output_tokens: 90, total_tokens: 8090 },
      });
    }
    return json(res, 404, { error: { message: "not found" } });
  }

  // ---- Outages for the health probes: { "auth" | "storage" | "rest" → { status, delayMs } } ------------------------
  const outages = new Map();
  const outageTarget = (p) =>
    p.startsWith("/auth/v1")
      ? "auth"
      : p.startsWith("/storage/v1")
        ? "storage"
        : p.startsWith("/rest/v1")
          ? "rest"
          : null;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, base);
    try {
      if (url.pathname === "/__test/outage" && req.method === "POST") {
        const { target, status = null, delayMs = 0 } = await readJson(req);
        if (!["auth", "storage", "rest"].includes(target))
          return json(res, 400, { message: "target: auth | storage | rest" });
        outages.set(target, { status, delayMs: Math.min(Number(delayMs) || 0, 15_000) });
        return json(res, 200, {});
      }
      if (url.pathname === "/__test/outage" && req.method === "DELETE") {
        outages.clear();
        return json(res, 200, {});
      }
      const outage = req.headers["x-cellr-probe"] ? outages.get(outageTarget(url.pathname)) : null;
      if (outage) {
        if (outage.delayMs) await new Promise((r) => setTimeout(r, outage.delayMs));
        if (outage.status) return json(res, outage.status, { message: "simulated outage" });
      }
      if (url.pathname === "/__health") {
        const r = await fetch(`${postgrestUrl}/`).catch(() => null);
        return json(res, r?.ok ? 200 : 503, { ok: Boolean(r?.ok) });
      }
      if (url.pathname === "/__test/otp")
        return json(res, 200, {
          code: codes.get(String(url.searchParams.get("email") ?? "").toLowerCase())?.code ?? null,
        });
      if (url.pathname === "/__test/sql" && req.method === "POST") {
        const { sql, params } = await readJson(req);
        const result = await db.query(sql, params ?? []);
        return json(res, 200, { rows: result.rows });
      }
      // The fake push service (push-receiver.mjs): what reached a phone, and making a phone "gone".
      if (url.pathname === "/__test/push/calls" && push)
        return json(res, 200, { calls: push.calls(url.searchParams.get("id") ?? "") });
      if (url.pathname === "/__test/push/gone" && req.method === "POST" && push) {
        push.markGone((await readJson(req)).id);
        return json(res, 200, {});
      }
      if (url.pathname.startsWith("/auth/v1")) return await handleAuth(req, res, url);
      if (url.pathname.startsWith("/rest/v1")) return await handleRest(req, res, url);
      if (url.pathname.startsWith("/openai/") || url.pathname.startsWith("/__test/openai"))
        return await handleOpenAi(req, res, url);
      if (url.pathname.startsWith("/storage/v1")) return await handleStorage(req, res, url);
      return json(res, 404, { message: "not found" });
    } catch (error) {
      console.error("[mock-supabase]", error);
      return json(res, 500, { message: String(error?.message ?? error) });
    }
  });

  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: base,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await db.end();
    },
  };
}
