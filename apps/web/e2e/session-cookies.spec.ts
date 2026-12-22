import { expect, test } from "@playwright/test";
import { signIn, uniqueEmail } from "./helpers";

// The Supabase session cookies are HttpOnly (src/lib/session-cookies.ts): a script on the page never sees a token.
test("after signing in, no script on the page can read the session cookies", async ({ page }) => {
  await signIn(page, uniqueEmail("cookies"));
  await page.reload(); // a page request through the proxy as well

  const session = (await page.context().cookies()).filter((cookie) =>
    cookie.name.startsWith("sb-"),
  );
  expect(session.length).toBeGreaterThan(0);
  for (const cookie of session)
    expect(cookie, cookie.name).toMatchObject({ httpOnly: true, path: "/" });

  const readable = await page.evaluate(() => document.cookie);
  expect(readable).not.toContain("sb-");
  // still signed in: the app works on the cookies the server reads
  await expect(page).not.toHaveURL(/\/sign-in/);
});
