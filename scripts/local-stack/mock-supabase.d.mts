export function isLocalDatabase(url: string): boolean;
export function startMockSupabase(options: {
  port: number;
  pgUrl: string;
  push?: unknown;
  postgrestUrl?: string;
  publishableKey?: string;
  serviceKey?: string;
  keys?: unknown;
  aiConsentOnSignIn?: boolean;
}): Promise<unknown>;
