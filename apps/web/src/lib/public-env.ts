import { z } from "zod";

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

export function parsePublicEnv(source: Record<string, string | undefined>): PublicEnv {
  const result = PublicEnvSchema.safeParse(source);
  if (!result.success) {
    // Names only — never echo values.
    const names = [...new Set(result.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new Error(`Missing or invalid environment variables: ${names}. See .env.example.`);
  }
  return {
    supabaseUrl: result.data.NEXT_PUBLIC_SUPABASE_URL,
    supabasePublishableKey: result.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  };
}

let cached: PublicEnv | undefined;
export function getPublicEnv(): PublicEnv {
  return (cached ??= parsePublicEnv(process.env));
}

/** True under `next dev`. (NODE_ENV is not configuration, but it is read here so no other file touches process.env.) */
export const isDevelopment = (): boolean => process.env.NODE_ENV === "development";
