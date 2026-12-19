import { createApiClient, type ApiClient } from "./api/client";
import { queryClient } from "./api/query-cache";
import { wipeKeychainOnFreshInstall } from "./auth/install-marker";
import { createSessionManager, type SessionManager } from "./auth/session";
import { createServerSignOut, signOut, type SignOutResult } from "./auth/sign-out";
import { createSupabaseAuthGateway, type AuthGateway } from "./auth/supabase-gateway";
import { createTokenStore } from "./auth/token-store";
import { ENVIRONMENTS, readConfig, type AppConfig } from "./config/env";
import { installMarkerFile } from "./device/install-marker-file";
import { keychainStorage } from "./device/secure-storage";
import { wipeCleaners } from "./wipe";

/**
 * The app's wiring: one of everything, built once from the build-time configuration. What a wipe clears is decided
 * in wipe.ts.
 */
export interface Runtime {
  config: AppConfig;
  session: SessionManager;
  auth: AuthGateway;
  api: ApiClient;
  signOut(): Promise<SignOutResult>;
}

export type RuntimeResult = { ok: true; runtime: Runtime } | { ok: false; problems: string[] };

export function createRuntime(config: AppConfig): Runtime {
  const auth = createSupabaseAuthGateway({
    supabaseUrl: config.supabaseUrl,
    publishableKey: config.supabasePublishableKey,
  });
  const store = createTokenStore({
    storage: keychainStorage,
    environment: config.environment,
    environments: ENVIRONMENTS,
    binding: config.binding,
  });
  const session = createSessionManager({
    store,
    refresh: (refreshToken) => auth.refresh(refreshToken),
    beforeFirstRead: () => wipeKeychainOnFreshInstall(installMarkerFile, store),
    cleaners: wipeCleaners(queryClient),
  });
  const api = createApiClient({ baseUrl: config.apiBaseUrl, session });
  const endServerSession = createServerSignOut({ baseUrl: config.apiBaseUrl });
  return {
    config,
    session,
    auth,
    api,
    signOut: () => signOut({ session, endServerSession }),
  };
}

let cached: RuntimeResult | null = null;

export function getRuntime(): RuntimeResult {
  if (cached) return cached;
  const parsed = readConfig();
  cached = parsed.ok
    ? { ok: true, runtime: createRuntime(parsed.config) }
    : { ok: false, problems: parsed.problems };
  return cached;
}
