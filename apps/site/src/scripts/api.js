// What every page with a signup shares: talking to the waitlist, and the key to your own spot.
const KEY = "cellr-key";
export function myKey() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // private browsing: the e-mail still leads back to the spot
  }
}
export function keepKey(value) {
  try {
    value ? localStorage.setItem(KEY, value) : localStorage.removeItem(KEY);
  } catch {
    /* as above */
  }
}

/** Fetch that tries again: Safari on a phone loses the first POST after another app was in front (worker/send.ts). */
async function send(path, init) {
  for (let left = 2; ; left--) {
    try {
      return await fetch(path, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      if (!left) throw error;
      await new Promise((go) => setTimeout(go, left === 2 ? 250 : 1500));
    }
  }
}
export async function call(path, body, key = null) {
  const answer = await send(
    "/api/waitlist" + path,
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : { headers: key ? { "x-cellr-key": key } : {} },
  );
  const data = await answer.json();
  if (!answer.ok) throw Object.assign(new Error("waitlist"), { reason: data.error });
  return data;
}
export const trouble = (e) =>
  ({
    email: "That email address doesn’t look complete.",
    "slow-down": "That was a lot at once. Try again in a minute.",
    link: "This link no longer works.",
  })[e.reason] ?? "That didn’t work. Check your connection and try again.";
