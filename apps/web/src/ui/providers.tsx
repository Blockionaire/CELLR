"use client";

import { MotionConfig } from "motion/react";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api";
import { RegisterServiceWorker } from "./register-sw";
import { watchSession } from "./session-watch";
import { ToastProvider } from "./toast";

/**
 * `onChanged` runs after ANY successful change (add a bottle, rate, move…): the server-rendered parts of the
 * pages the browser kept in memory are thrown away, so the next visit to a tab is never out of date.
 * A change marked `meta: { refresh: false }` skips it: signing in, where refreshing the sign-in page would
 * send the now signed-in person away before the flow is finished.
 */
function makeQueryClient(onChanged: () => void) {
  return new QueryClient({
    mutationCache: new MutationCache({
      onSuccess: (_data, _vars, _ctx, mutation) => {
        if (mutation.meta?.refresh !== false) onChanged();
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true, // an installed PWA is "focused" every time it is opened
        retry: (failureCount, error) =>
          failureCount < 2 && (!(error instanceof ApiError) || error.retryable),
      },
    },
  });
}

/** Client-side providers. `reducedMotion="user"` honours prefers-reduced-motion everywhere: transforms drop, fades stay. */
export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [queryClient] = useState(() => makeQueryClient(() => router.refresh()));
  // someone else signed in meanwhile (another tab): start over for them, with nothing of the previous person cached;
  // meanwhile every request says whose screens it was put together for (x-cellr-person)
  useEffect(() => watchSession(queryClient, () => window.location.reload()), [queryClient]);
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>{children}</ToastProvider>
        <RegisterServiceWorker />
      </MotionConfig>
    </QueryClientProvider>
  );
}
