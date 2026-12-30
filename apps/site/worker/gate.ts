/** Both are hashed first, so the comparison takes equally long whatever differs. */
async function same(a: string, b: string): Promise<boolean> {
  const hash = async (v: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.reduce((differs, byte, i) => differs | (byte ^ (y[i] ?? 0)), 0) === 0;
}

/** The door of the private preview: null lets the visitor in. Without a password set, nobody gets in. */
export async function gate(
  request: Request,
  password: string | undefined,
): Promise<Response | null> {
  const headers = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };
  if (!password) return new Response("This preview is closed.", { status: 503, headers });
  let login = "";
  try {
    login = atob(request.headers.get("authorization")?.match(/^Basic (.+)$/)?.[1] ?? "");
  } catch {
    // not base64: the same as no password
  }
  if (await same(login, `cellr:${password}`)) return null;
  return new Response("This is a private preview of the CELLR website.", {
    status: 401,
    headers: { ...headers, "www-authenticate": 'Basic realm="CELLR preview", charset="UTF-8"' },
  });
}
