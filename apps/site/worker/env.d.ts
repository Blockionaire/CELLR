/** Set per environment in Cloudflare, never in this repository (docs/WEBSITE.md). The bindings are generated. */
interface Env {
  /** The site's own address, "https://" and the host. Unset: the address of the request, and no hourly e-mails. */
  SITE_URL?: string;
  /** Who the confirmation e-mail comes from, for example "CELLR <hello@example.com>". */
  MAIL_FROM?: string;
  /** Secret. A Resend key that may only send. */
  RESEND_API_KEY?: string;
  /** Secret, while the door is closed: what the password page asks for. Production and preview each have their own. */
  PREVIEW_PASSWORD?: string;
  /** Secret: the password of /admin, where the owner sees and manages the list. Unset: /admin is closed. */
  ADMIN_PASSWORD?: string;
}
