/**
 * The restored project a restore is for (review run 19, m-a): `hold --project-ref` records it, storage-done requires
 * the Storage report's target to be it, certify requires it recorded. A Supabase project ref is 20 lowercase letters
 * and digits (as scripts/storage-backup/src/config.ts checks it).
 */
export const PROJECT_REF = /^[a-z0-9]{20}$/;

/**
 * The project refs a Supabase connection string names: the direct host db.<ref>.supabase.co (or <ref>.supabase.co),
 * the pooler's user postgres.<ref>. None for a local or self-hosted database: there is nothing to cross-check.
 */
export function refsOfDbUrl(url: string): string[] {
  try {
    const u = new URL(url);
    const refs = [
      /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(u.hostname)?.[1],
      /^([a-z0-9]{20})\.supabase\.co$/.exec(u.hostname)?.[1],
      /^postgres\.([a-z0-9]{20})$/.exec(decodeURIComponent(u.username))?.[1],
    ];
    return [...new Set(refs.filter((r): r is string => !!r))];
  } catch {
    return [];
  }
}
