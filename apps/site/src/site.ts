/** What the owner fills in when the site is built (docs/WEBSITE.md). All of it may be missing. */
const read = (name: string): string | null => process.env[name]?.trim() || null;

function address(value: string | null): string | null {
  if (!value) return null;
  const url = new URL(value); // a wrong address stops the build
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash)
    throw new Error("CELLR_SITE_URL is https:// and the host, nothing after it");
  return url.origin;
}

export const site = {
  url: address(read("CELLR_SITE_URL")),
  name: read("CELLR_LEGAL_NAME"),
  email: read("CELLR_CONTACT_EMAIL"),
  registration: read("CELLR_LEGAL_REGISTRATION"),
};
export const isDraft = !site.name || !site.email;
