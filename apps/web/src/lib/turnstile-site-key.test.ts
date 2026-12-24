import { describe, expect, it } from "vitest";
import { turnstileSiteKeyIn } from "./turnstile-site-key";

// Cloudflare's public test keys (https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
const SITE = "1x00000000000000000000AA";
const SECRET = "1x0000000000000000000000000000000AA";

describe("CELLR_TURNSTILE_SITE_KEY", () => {
  it("a site key switches the check on", () => {
    expect(turnstileSiteKeyIn({ CELLR_TURNSTILE_SITE_KEY: SITE })).toBe(SITE);
    expect(turnstileSiteKeyIn({ CELLR_TURNSTILE_SITE_KEY: ` ${SITE}\n` })).toBe(SITE);
  });
  it.each([undefined, "", "on", "true", `"${SITE}"`, `${SITE}<script>`])(
    "anything else, and nothing at all, leaves it off: %j",
    (value) => expect(turnstileSiteKeyIn({ CELLR_TURNSTILE_SITE_KEY: value })).toBeNull(),
  );
  it("the secret key, pasted here by mistake, is never shown to visitors", () => {
    expect(turnstileSiteKeyIn({ CELLR_TURNSTILE_SITE_KEY: SECRET })).toBeNull();
  });
});
