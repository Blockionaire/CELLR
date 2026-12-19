import { randomUUID } from "expo-crypto";
import { createApiClient, type ApiClient, type Fetch } from "./api/client";
import { withWriteFaults, type WriteFaults } from "./api/faults";
import { queryClient } from "./api/query-cache";
import { wipeKeychainOnFreshInstall } from "./auth/install-marker";
import { createSessionManager, type SessionManager } from "./auth/session";
import { createServerSignOut, signOut, type SignOutResult } from "./auth/sign-out";
import { createSupabaseAuthGateway, type AuthGateway } from "./auth/supabase-gateway";
import { createTokenStore } from "./auth/token-store";
import { ENVIRONMENTS, readConfig, type AppConfig } from "./config/env";
import { createCamera } from "./device/camera";
import { imageCache } from "./device/image-cache";
import { installMarkerFile } from "./device/install-marker-file";
import { photoFileSystem } from "./device/photo-file-system";
import { keychainStorage } from "./device/secure-storage";
import { createScanFlow, type ScanFlow } from "./scan/flow";
import { createPhotoFileRegistry } from "./scan/photo-files";
import { createScanStore, type ScanStore } from "./scan/store";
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
  scans: ScanStore;
  scan: ScanFlow;
  /** The debug switch "drop the next write's answer" (protocol T6): development builds only, else null. */
  faults: WriteFaults | null;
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
  const scans = createScanStore();
  const photoFiles = createPhotoFileRegistry(photoFileSystem);
  const session = createSessionManager({
    store,
    refresh: (refreshToken) => auth.refresh(refreshToken),
    beforeFirstRead: () => wipeKeychainOnFreshInstall(installMarkerFile, store),
    cleaners: wipeCleaners({ queryClient, scans, photoFiles, imageCache }),
  });
  const platformFetch: Fetch = (input, init) => fetch(input, init);
  const debug = __DEV__ ? withWriteFaults(platformFetch) : null;
  const api = createApiClient({
    baseUrl: config.apiBaseUrl,
    session,
    fetch: debug?.fetch ?? platformFetch,
  });
  const endServerSession = createServerSignOut({ baseUrl: config.apiBaseUrl });
  const scan = createScanFlow({
    api,
    store: scans,
    camera: createCamera(photoFiles),
    files: photoFiles,
    newKey: randomUUID,
    currentUser: () => session.getSnapshot().userId,
    // A saved or placed bottle changes the cellar and the places, also when it lands after the scanner was left.
    changed: (userId) => {
      void queryClient.invalidateQueries({ queryKey: ["cellar", userId] });
      void queryClient.invalidateQueries({ queryKey: ["racks", userId] });
    },
  });
  return {
    config,
    session,
    auth,
    api,
    scans,
    scan,
    faults: debug?.faults ?? null,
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
