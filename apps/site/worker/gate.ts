/**
 * The door of the private preview: a page of its own that asks for the password, then a cookie. Not the browser's login
 * window: some browsers and mail apps never show it, and then nobody gets in.
 */
const LOGIN = "/preview-login";
const COOKIE = "__Host-cellr-preview";
const DAYS = 30;

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** What the cookie holds: it proves the password without containing it, and a new password ends every visit. */
async function pass(password: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    text.encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, text.encode("cellr website preview")));
}

/** Two texts of the same length, compared without stopping at the first difference. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let differs = 0;
  for (let i = 0; i < a.length; i++) differs |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return differs === 0;
}

/** Phones add spaces and a capital to what is typed. */
const typed = (value: string) => value.trim().toLowerCase();

const page = (nonce: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>CELLR preview</title>
<style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100svh;display:grid;place-content:center;justify-items:center;padding:24px;text-align:center;color:#f4ece6;font:17px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;background:radial-gradient(90% 60% at 50% 34%,#4a1422,#260d15 45%,#0e090b) #0e090b}
h1{margin:0 0 6px;font:400 44px/1.05 Georgia,"Times New Roman",serif}p{margin:0;color:#ccbfb9}form{display:grid;gap:12px;width:min(340px,100%);margin-top:26px}
input,button{width:100%;height:54px;border-radius:99px;font:inherit;text-align:center}input{border:1px solid rgb(255 255 255/.35);background:rgb(14 9 11/.62);color:inherit}
button{border:0;background:#d9b873;color:#1a1012;font-weight:600;cursor:pointer}:focus-visible{outline:2px solid #e6c98e;outline-offset:3px}#say{min-height:1.5em;color:#f3b7a0}</style></head>
<body><h1>Private preview</h1><p>The CELLR website is not public yet.</p>
<form id="door"><input id="word" name="password" type="text" required autofocus autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Password" aria-label="Password"><button>Open the preview</button><p id="say" role="alert"></p></form>
<script nonce="${nonce}">
document.getElementById("door").addEventListener("submit", async (event) => {
  event.preventDefault();
  const say = document.getElementById("say");
  say.textContent = "";
  try {
    const answer = await fetch("${LOGIN}", { method: "POST", body: document.getElementById("word").value });
    if (answer.ok) location.reload(); // the same address, with the part after # that a link in an e-mail needs
    else say.textContent = answer.status === 429 ? "Too many tries. Wait a minute." : "That is not the password.";
  } catch { say.textContent = "That didn’t work. Check your connection."; }
});
</script></body></html>`;

/** Null lets the visitor in. Without a password set, nobody gets in. */
export async function gate(request: Request, env: Env): Promise<Response | null> {
  const headers = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" };
  if (!env.PREVIEW_PASSWORD) {
    return new Response("This preview is closed.", { status: 503, headers });
  }
  const password = typed(env.PREVIEW_PASSWORD);
  const right = await pass(password);

  if (request.method === "POST" && new URL(request.url).pathname === LOGIN) {
    const visitor = request.headers.get("cf-connecting-ip") ?? "unknown";
    const { success } = await env.LIMIT.limit({ key: `login ${visitor}` });
    if (!success) return new Response(null, { status: 429, headers });
    const word = typed((await request.text()).slice(0, 200));
    if (!same(await pass(word || " "), right)) return new Response(null, { status: 401, headers });
    const cookie = `${COOKIE}=${right}; Path=/; Max-Age=${DAYS * 86_400}; Secure; HttpOnly; SameSite=Lax`;
    return new Response(null, { status: 204, headers: { ...headers, "set-cookie": cookie } });
  }

  const cookies = (request.headers.get("cookie") ?? "").split(/;\s*/);
  const shown = cookies.find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? "";
  if (same(shown, right)) return null;
  // A page of the site asks for the password; its files and the list only say no.
  if (request.method !== "GET" || !request.headers.get("accept")?.includes("text/html")) {
    return new Response("This is a private preview of the CELLR website.", {
      status: 401,
      headers,
    });
  }
  const nonce = crypto.randomUUID();
  return new Response(page(nonce), {
    status: 401,
    headers: {
      ...headers,
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  });
}
