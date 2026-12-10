/**
 * The restored project a restore is for (review run 19, m-a): `hold --project-ref` records it, storage-done requires
 * the Storage report's target to be it, certify requires it recorded. A Supabase project ref is 20 lowercase letters
 * and digits (as scripts/storage-backup/src/config.ts checks it).
 */
export const PROJECT_REF = /^[a-z0-9]{20}$/;

export interface DbUrlProject {
  /** The project refs the connection string names (host or pooler user); a typo in --project-ref differs from them. */
  refs: string[];
  /**
   * Every host is this machine (loopback, a Unix socket, or none given): a local stack names no project, and there is
   * nothing to cross-check. False for any other host that names no ref (a raw IP, a custom name, a pooler reached as
   * plain `postgres`), and for a string that cannot be read: `hold` then refuses unless the operator says
   * --unchecked-url (review run 20, n-1).
   */
  local: boolean;
}

const hostRef = (h: string) =>
  /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(h)?.[1] ??
  /^([a-z0-9]{20})\.supabase\.co$/.exec(h)?.[1];
const userRef = (u: string) => /^postgres\.([a-z0-9]{20})$/.exec(u)?.[1];

/** A host as it resolves: lowercase, no trailing dot, no IPv6 brackets. */
const normalHost = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/\.+$/, "");

const isLocal = (host: string) =>
  host === "" ||
  host.startsWith("/") || // a Unix socket directory
  host === "localhost" ||
  host.endsWith(".localhost") ||
  /^127(\.\d{1,3}){3}$/.test(host) ||
  host === "::1";

const decoded = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** libpq's keyword/value form: `host=… port=… user=… dbname=…`, values optionally single-quoted with \ escapes. */
function keywordPairs(s: string): Map<string, string> | null {
  const pairs = new Map<string, string>();
  const re = /\s*([A-Za-z_]+)\s*=\s*('(?:[^'\\]|\\.)*'|[^\s']+)\s*/y;
  let end = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const raw = m[2]!;
    pairs.set(
      m[1]!.toLowerCase(),
      raw.startsWith("'") ? raw.slice(1, -1).replace(/\\(.)/g, "$1") : raw,
    );
    end = re.lastIndex;
  }
  return pairs.size && s.slice(end).trim() === "" ? pairs : null;
}

/**
 * What a connection string says about the project it reaches: the URL form (postgres:// or postgresql://, with `host`
 * and `user` also read from its query, as libpq reads them) or the keyword form. Hosts are lowercased and lose a
 * trailing dot, so `DB.<REF>.SUPABASE.CO.` names <ref> as well.
 */
export function projectOfDbUrl(conn: string): DbUrlProject {
  const s = conn.trim();
  let hosts: string[];
  let users: string[];
  if (/^postgres(ql)?:\/\//i.test(s)) {
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return { refs: [], local: false };
    }
    hosts = [
      decoded(u.hostname),
      ...u.searchParams.getAll("host").flatMap((h) => h.split(",")),
      ...u.searchParams.getAll("hostaddr").flatMap((h) => h.split(",")),
    ];
    users = [decoded(u.username), ...u.searchParams.getAll("user")];
  } else {
    const kv = keywordPairs(s);
    if (!kv) return { refs: [], local: false };
    hosts = [...(kv.get("host") ?? "").split(","), ...(kv.get("hostaddr") ?? "").split(",")];
    users = [kv.get("user") ?? ""];
  }
  const all = [...new Set(hosts.map(normalHost))];
  // an empty host beside a named one is only the URL's empty authority (postgresql:///db?host=…)
  const hs = all.length > 1 ? all.filter((h) => h !== "") : all;
  const refs = new Set<string>();
  for (const h of hs) {
    const r = hostRef(h);
    if (r) refs.add(r);
  }
  for (const u of users) {
    const r = userRef(u.trim().toLowerCase());
    if (r) refs.add(r);
  }
  return { refs: [...refs], local: hs.every(isLocal) };
}
