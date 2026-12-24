/**
 * The site key of Cloudflare Turnstile, the robot check before a code is e-mailed (docs/OPEN-SIGNUP.md). It is public:
 * every browser that does the check is shown it. The secret key that goes with it is in Supabase only, never here.
 *
 * CELLR_TURNSTILE_SITE_KEY: unset, empty or not shaped like a site key = no check. A secret key pasted here by mistake
 * looks almost the same, so it cannot be told apart by its shape except by its length (35 characters, a site key has
 * 24): anything that long is refused rather than shown to every visitor.
 */
export function turnstileSiteKeyIn(
  env: Readonly<Record<string, string | undefined>>,
): string | null {
  const key = env.CELLR_TURNSTILE_SITE_KEY?.trim() ?? "";
  return /^[0-9]x[0-9A-Za-z_-]{20,30}$/.test(key) ? key : null;
}
