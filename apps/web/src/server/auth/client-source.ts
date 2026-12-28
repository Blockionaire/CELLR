import "server-only";
import { isOnVercel } from "@/server/env";
import { logWarn } from "@/server/log";

let warned = false;

/**
 * Who is asking, for the per-visitor budgets of the PIN (migration 0083) and of sign-in codes (migration 0092): the caller's address as the platform saw it, or
 * null where the server cannot know it.
 *
 * Only on Vercel (`isOnVercel`: `VERCEL` is "1", set by the platform at run time), and only from `x-vercel-forwarded-for`: Vercel's
 * edge sets it to the address of the client that connected to it, and documents that it overwrites the forwarded
 * headers a client sends, to prevent spoofing. `x-forwarded-for` is not used: a proxy in front of Vercel may rewrite it,
 * and `x-real-ip` is not used: that Vercel replaces a client's own value is not documented. Off Vercel (a local server,
 * the end-to-end tests) every such header is whatever the client sent, so none is trusted: null, and only the budgets
 * that do not depend on the visitor apply (the PIN's global one, a code's per address).
 *
 * The address is reduced to what one caller cannot vary at will: an IPv4 address whole, an IPv6 address to its /64
 * (one connection usually holds a whole /64). On Vercel without a usable header, every such request shares one
 * bucket, so a missing or broken header is not a way around the budget; that is logged once per server instance, because
 * the budgets per visitor then do not work as meant. The database stores only a salted hash of the
 * result, with a salt per UTC day: the hourly clean-up deletes that salt within an hour after its day ends, so a hash
 * can be tied to an address only during its own day and up to an hour after it. The hashed counts themselves go within
 * an hour after they are a day old: at most two days and an hour after their day began.
 */
export function clientSource(request: Request, onVercel: boolean = isOnVercel()): string | null {
  if (!onVercel) return null;
  const first = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const source = first ? (ipv4(first) ?? ipv6Prefix(first)) : null;
  if (source) return source;
  const reason = first ? "unreadable" : "unknown";
  if (!warned) {
    warned = true;
    logWarn("client_source_unusable", { reason }); // never the value
  }
  return reason;
}

function ipv4(value: string): string | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  return octets.every((n) => n >= 0 && n <= 255) ? `v4:${octets.join(".")}` : null;
}

/** The first four groups of an IPv6 address (its /64); an IPv4-mapped address is its IPv4 address. */
function ipv6Prefix(value: string): string | null {
  const address = value
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "")
    .toLowerCase();
  if (!/^[0-9a-f:.]+$/.test(address) || !address.includes(":")) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped?.[1]) return ipv4(mapped[1]);
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const groups = (half: string) => (half ? half.split(":") : []);
  const head = groups(halves[0] ?? "");
  const tail = halves.length === 2 ? groups(halves[1] ?? "") : [];
  if (tail.some((group) => group.includes("."))) return null;
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (all.length !== 8 || !all.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return null;
  return `v6:${all
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}
