import { expect, test } from "@playwright/test";

// WP2: the privacy policy, terms and support page are public, in Dutch and English, and say they are a draft (and
// are not indexed) while who runs CELLR is not configured, as on the test servers. Only the name and
// the contact e-mail are shown publicly: never a postal address.
const PAGES = [
  { path: "/privacy", en: "Privacy policy", nl: "Privacybeleid" },
  { path: "/terms", en: "Terms of use", nl: "Gebruiksvoorwaarden" },
  { path: "/support", en: "Support", nl: "Hulp" },
  { path: "/sources", en: "Data sources", nl: "Gegevensbronnen" },
];

for (const p of PAGES) {
  test(`signed out: ${p.path} loads in both languages, marked as a draft and not indexed`, async ({
    page,
  }) => {
    for (const lang of ["en", "nl"] as const) {
      const response = await page.goto(`${p.path}?lang=${lang}`);
      expect(response?.status()).toBe(200);
      await expect(page).toHaveURL(new RegExp(`${p.path}\\?lang=${lang}$`)); // not sent to sign-in
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(p[lang]);
      await expect(page.getByTestId("legal-draft")).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
      await expect(page.locator("article")).toHaveAttribute("lang", lang);
      expect(await response?.text()).toContain(`<html lang="${lang}"`); // as a search engine reads it
      // no address line at all, not even an empty one
      await expect(page.locator("dt", { hasText: /^(Address|Adres)$/ })).toHaveCount(0);
    }
  });
}

test("the sign-in page links to all four", async ({ page }) => {
  await page.goto("/sign-in");
  for (const path of ["/privacy", "/terms", "/support", "/sources"])
    await expect(page.locator(`a[href="${path}"]`)).toBeVisible();
  await page.locator('a[href="/privacy"]').click();
  await expect(page).toHaveURL(/\/privacy$/);
});
