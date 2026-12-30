/** Set per environment in Cloudflare, never in this repository (docs/WEBSITE.md). The bindings are generated. */
interface Env {
  /** The site's own address, "https://" and the host. Unset: the address of the request, and no hourly e-mails. */
  SITE_URL?: string;
  /** Who the confirmation e-mail comes from, for example "CELLR <hello@example.com>". */
  MAIL_FROM?: string;
  /** Secret. A Resend key that may only send. */
  RESEND_API_KEY?: string;
  /** Secret, preview only: what the preview's own login page asks for. */
  PREVIEW_PASSWORD?: string;
}
