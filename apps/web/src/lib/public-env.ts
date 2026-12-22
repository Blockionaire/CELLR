import { z } from "zod";
import { databaseAddressIn } from "./smart-cellar-write-target";
import { assertRuntimeIsolation } from "./database-isolation";

/**
 * Environment values that Supabase designs to be public (the project URL and the publishable key). Today they are NOT
 * in the browser bundle: they are read from the whole `process.env` object at run time, never as the literal member
 * reference Next.js would inline, and only the proxy and the server use them. A native app would be the first place
 * the key is distributed (docs/mobile/NATIVE-AUTH-CONTRACT.md §1.1).
 * Kept free of `server-only` so the proxy and tests can use it. Secrets live in src/server/**.
 */
const PublicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
});

export interface PublicEnv {
  supabaseUrl: string;
  supabasePublishableKey: string;
}

/**
 * The database address is normalised the one way every check reads it (`databaseAddressIn`,
 * lib/smart-cellar-write-target.ts), and the address returned is that normalised value itself, never what the schema
 * makes of it: the schema only says whether it is a URL. So the clients are created with exactly the address preview
 * isolation judged.
 */
export function parsePublicEnv(source: Record<string, string | undefined>): PublicEnv {
  const address = databaseAddressIn(source);
  const result = PublicEnvSchema.safeParse({ ...source, NEXT_PUBLIC_SUPABASE_URL: address });
  // (no address never passes the schema; the second test is for the type)
  if (!result.success || address === undefined) {
    // Names only — never echo values.
    const names = result.success
      ? "NEXT_PUBLIC_SUPABASE_URL"
      : [...new Set(result.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new Error(`Missing or invalid environment variables: ${names}. See .env.example.`);
  }
  return {
    supabaseUrl: address,
    supabasePublishableKey: result.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}

let cached: PublicEnv | undefined;
export function getPublicEnv(): PublicEnv {
  if (cached) return cached;
  // One address, normalised once: what preview isolation judges is what parsePublicEnv returns and the clients use.
  const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: databaseAddressIn(process.env) };
  // Preview isolation: a deployment that says it is not production never serves the production database. This is
  // the one place the address is read, so the proxy and every server path stop here (lib/database-isolation.ts).
  assertRuntimeIsolation(env);
  return (cached = parsePublicEnv(env));
}

/** True under `next dev`. (NODE_ENV is not configuration, but it is read here so no other file touches process.env.) */
export const isDevelopment = (): boolean => process.env.NODE_ENV === "development";
