import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { sessionCookieOptions, withEveryChunk } from "@/lib/session-cookies";
import { getServerEnv } from "@/server/env";
import type { Database } from "./database.types";
import { noteSessionWrite } from "./session-writes";

export type Db = SupabaseClient<Database>;

/**
 * Cookie-session client for the web app. RLS applies as the signed-in user. Its cookies are HttpOnly, Secure but on
 * http localhost, and written only with a real session write, the whole session together (lib/session-cookies.ts).
 * The API answers that carry them are never cached (server/http-response.ts).
 */
export async function createCookieClient(): Promise<Db> {
  const { supabaseUrl, supabasePublishableKey } = getServerEnv();
  const store = await cookies();
  const request = await headers();
  return createServerClient<Database>(supabaseUrl, supabasePublishableKey, {
    cookieOptions: sessionCookieOptions({
      protocol: request.get("x-forwarded-proto"),
      host: request.get("x-forwarded-host") ?? request.get("host"),
    }),
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of withEveryChunk(list, store.getAll()))
            store.set(name, value, options);
          noteSessionWrite(store); // the answer then goes out as private, no-store (server/http.ts)
        } catch {
          // Called from a Server Component, where cookies are read-only. The proxy refreshes sessions.
        }
      },
    },
  });
}

/** Bearer-token client for native/mobile callers: same contract, same RLS, no cookies. */
export function createBearerClient(accessToken: string): Db {
  const { supabaseUrl, supabasePublishableKey } = getServerEnv();
  return createClient<Database>(supabaseUrl, supabasePublishableKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
