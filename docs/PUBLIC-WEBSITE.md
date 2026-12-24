# The public website

What a visitor without an account sees, and how the owner lets search engines find it. Nothing here names a host or a
value: the repository is public, the values are in Vercel.

## What is public

| Address    | Page                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------- |
| `/`        | the welcome page, for a visitor who is signed out. Signed in, `/` is the app (Home), as it always was |
| `/privacy` | the privacy policy                                                                                    |
| `/terms`   | the terms of use                                                                                      |
| `/support` | support                                                                                               |

Every other page asks for a sign-in and comes back afterwards. All four are in English and Dutch: the visitor's own
choice or browser decides, and `?lang=en` or `?lang=nl` picks one, in `<html lang>` too (the proxy tells the root layout,
`apps/web/src/i18n/page-language.ts`).

- `apps/web/src/proxy.ts` shows the welcome page at `/` by rewriting the request to `/welcome`, which is no address of
  its own (it leads back to `/`). The welcome page reads no session and no database, and sets no cookie, so it stays up
  when the database is down.
- The installed web app opens `/` too. Signed out it goes straight on to the sign-in page
  (`features/welcome/installed-app-door.tsx`).
- The texts are `welcome` in `apps/web/messages/{en,nl}.json`. They say only what CELLR does today: no prices, numbers
  of users, reviews or claims about accuracy, and nothing that is not in version 1 (friends, the Sommelier). The
  drawings are CELLR's own, and every wine in them is invented.

## The variables

Server only, in Vercel's **Production** environment, never in the repository. All three may stay unset.

| Name                    | Value                                                                                            | Unset                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| `CELLR_SITE_URL`        | the site's own address: `https://` and the host, nothing after it                                | no canonical link, no Open Graph address |
| `CELLR_PUBLIC_INDEXING` | exactly `on` lets search engines index the four public pages                                     | nothing is indexed                       |
| `CELLR_APP_STORE_URL`   | the app's page in Apple's App Store (an `apps.apple.com` address); anything else counts as unset | no App Store button                      |

What the pages say about creating an account ("invite-only", or that anyone can) follows `CELLR_SIGNUP_TEXTS`:
[OPEN-SIGNUP.md](OPEN-SIGNUP.md).

The rule is in `apps/web/src/lib/public-site.ts`. `CELLR_PUBLIC_INDEXING=on` opens nothing by itself. It also needs a
valid `CELLR_SITE_URL`, a Vercel production deployment and production's own database. So previews, `cellr-staging` and
every local build stay out of search engines whatever is set there.

## How search engines are kept out

Every answer carries `X-Robots-Tag: noindex, nofollow` (`apps/web/next.config.ts`). When the switch is open, only `/`,
`/privacy`, `/terms` and `/support` lose it, and only on the host in `CELLR_SITE_URL`; another address of the same
deployment keeps it. A legal page that is still a draft (`CELLR_LEGAL_NAME` or `CELLR_CONTACT_EMAIL` missing) also
says noindex in the page itself, and is not in the sitemap.

`/robots.txt` does not close the site, on purpose: a crawler that may not fetch a page never reads its noindex, and
can then still list the bare address. It leaves out `/api/`, and names the sitemap once the switch is open.
`/sitemap.xml` lists the public pages, or nothing while the switch is off.

## The day the site may be found

1. Check that `/privacy`, `/terms` and `/support` show no "Draft" notice, and read the welcome page in both languages.
2. In Vercel, Production only: set `CELLR_SITE_URL`, then `CELLR_PUBLIC_INDEXING` to `on`.
3. Redeploy production. The header is fixed when the app is built, so a changed variable counts from the next
   deployment.
4. Check, with the site's own address for `$SITE`:
   ```bash
   curl -sI "$SITE/"        | grep -i x-robots-tag   # all
   curl -sI "$SITE/privacy" | grep -i x-robots-tag   # all
   curl -sI "$SITE/sign-in" | grep -i x-robots-tag   # noindex, nofollow
   curl -s  "$SITE/robots.txt"                       # names the sitemap
   curl -s  "$SITE/sitemap.xml"                      # four pages, on the site's own address
   ```
   The same on staging must say `noindex, nofollow` for `/`.
5. Optional: tell the search engines about the sitemap in their own webmaster tools. That is an account of the owner's,
   and a new entry in [TOOLS.md](TOOLS.md). Without it they find the site by themselves, later.

**To go back:** remove `CELLR_PUBLIC_INDEXING` (or set anything but `on`) and redeploy. Every page says noindex again. A
search engine drops a page when it next visits it, which can take days or weeks; its webmaster tools can hide one sooner.

**When the app is in the App Store:** set `CELLR_APP_STORE_URL` and redeploy. The button appears beside "Sign in".
