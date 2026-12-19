/**
 * The mark of a deployment that is NOT the real CELLR: a small pill at the top of every page, on a hosted database
 * that is not production (lib/database-isolation.ts, `environmentLabelIn`). It answers one question at a glance,
 * "whose data am I looking at?", for a reviewer with a preview and the real app side by side on one phone.
 *
 * Ink on canvas turned around: solid in both themes, so whatever lies under it never shows through.
 *
 * Never on production and never on the local stack, so no picture of the end-to-end or design suites changes. It
 * takes no tap (what is under it stays reachable), sits below the notch, and is left out of print. The word is not
 * translated: it names an environment, like a product name.
 */
export function EnvironmentBadge() {
  return (
    <div
      data-testid="environment-badge"
      className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.25rem)] z-[200] flex justify-center print:hidden"
    >
      <span className="rounded-full bg-ink px-2 py-0.5 text-caption font-medium text-canvas shadow-sm">
        Staging
      </span>
    </div>
  );
}
