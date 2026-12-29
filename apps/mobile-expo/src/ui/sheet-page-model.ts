/** The pages that are a sheet themselves (`presentation: "modal"` in app/_layout.tsx; navigation.test.ts compares). */
export const SHEET_PAGES: readonly string[] = ["scan", "scan-batch", "consent"];

/**
 * Whether the page may be left now. A page that is busy hides iOS's back button (`headerBackVisible: false`, as the
 * import does while it sends): its Close button goes with it.
 */
export const mayClose = (options: { headerBackVisible?: boolean | undefined }): boolean =>
  options.headerBackVisible !== false;

/**
 * Whether a page stands in a sheet: it is one, or it was opened over one. iOS then draws no back button in its bar,
 * as nothing lies under it in the same sheet (NativeStackView shows every page over a modal as a modal).
 */
export function inSheet(
  routes: readonly { key: string; name: string }[],
  key: string | undefined,
): boolean {
  const at = routes.findIndex((route) => route.key === key);
  return routes.slice(0, at + 1).some((route) => SHEET_PAGES.includes(route.name));
}
