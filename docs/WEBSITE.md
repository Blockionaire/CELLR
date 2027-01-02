# The promo website and its waitlist

`apps/site`: the landing page that follows a bottle from label to glass, with one goal: people on the waitlist for the
iPhone app. It is a package of its own and shares nothing with the web app: no code, no database, no key. (The web app's own
welcome page is something else: [PUBLIC-WEBSITE.md](PUBLIC-WEBSITE.md).)

**Not public yet.** The live version can stand on its own domain behind a closed door (below); opening it is the owner's decision.

| Part                       | What it is                                                                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `src/pages`, `src/layouts` | Astro pages, built to plain files: the page, privacy, terms, support, not found                                                     |
| `src/content/guides`       | the wine guides, one Markdown file each (below)                                                                                     |
| `src/scripts`              | the page's behaviour. `main.js` starts everything; `film.js` (the moving bottles) comes last and may be missing                     |
| `src/survey.ts`            | the questions after signing up, for the page, the Worker and the owner's page together                                              |
| `studio/`                  | the 3D scene, filmed in advance into `labels/<set>/film/`. Not part of the site ([labels/README.md](../apps/site/labels/README.md)) |
| `labels/`                  | what is printed on the bottles, as a folder that can be swapped ([labels/README.md](../apps/site/labels/README.md))                 |
| `worker/`                  | one Cloudflare Worker: `/api/waitlist`, the closed door, the owner's page `/admin`, the hourly round                                |
| `migrations/`              | the waitlist's table (Cloudflare D1, SQLite). Like Supabase's: never edit one that has been applied                                 |
| `wrangler.jsonc`           | both environments. No ids and no addresses: databases are found by name                                                             |

## How the waitlist works

- Whoever signs up gets the lowest free founder number of 1 to 100 straight away, and one e-mail with a link.
- Confirmed within 48 hours of the e-mail: the number stays theirs. Not confirmed: the number goes back. After 14 days an
  address that was never confirmed is deleted.
- After 100 the page becomes a normal waitlist by itself.
- "Leave the list" in the e-mail deletes the row and frees the number.
- The count on the page is the real count. A signup nobody confirmed yet counts too, for at most 48 hours after the e-mail.
- If the e-mail cannot be sent, the signup is kept and the hourly round tries again (20 an hour, production and preview,
  only when `SITE_URL` is set).
- Signing up again with a known address sends the e-mail again, at most every ten minutes, and shows no number.
- Ten requests a minute for each internet address; a hidden field catches simple scripts. A real robot check (Turnstile) is
  not built: add it before paid advertising.

- Signing up is followed by five questions, one at a time, all optional. A browser shows them once by itself (`cellr-survey` in
  its storage); whoever did not finish finds a quiet link on the screen about their spot. Another question is a new entry in
  `src/survey.ts`, a new column by migration, and a line in the privacy text.

## Seeing and managing the list

`/admin` on the site, behind a password of its own (`ADMIN_PASSWORD`; without one it is closed for everyone). It works the same
with the door closed or open, and search engines are told to stay away. It shows who signed up, who confirmed and what they answered,
with totals for each question. You can send the confirmation e-mail again, delete someone (the founder number is free again) and
download the list for Excel. Every visitor's private link and key stay out of it.

## The wine guides

Pages that answer what wine lovers look up ("when to drink Barolo"), so that people find CELLR in a search engine. Each is a
Markdown file in `src/content/guides`; its file name is its address: `/guides/when-to-drink-barolo`. The overview `/guides`
and `/sitemap.xml` follow by themselves. The fields at the top of a file are explained and checked in `src/content.config.ts`.

To add one:

1. Start from a question people really ask that we can answer well. Search engines treat many thin or near-identical pages
   as spam, and that hurts the whole site: no page for each vintage or village without something of its own to say.
2. Copy a guide from the same group. `answer` comes first on the page and has to stand on its own.
3. Every figure comes from a source that you opened yourself and that is listed in `sources`. Nothing found: leave it out, or call it
   CELLR's own estimate. In your own words, never a source's sentences.
4. Say of CELLR only what the iPhone app really does, and promise nothing about what founding members get.
5. `related` names two to five other guides, and one or two of those should name the new one in return.

`test/guides.test.ts` finds links and calculator entries that lead nowhere. The calculator's years are in `src/guides.ts`, each
taken from the guide it names. The guides load no film and no 3D: a picture, the signup and, on one page, the calculator.

The free spreadsheet (`public/downloads/cellr-wine-cellar.xlsx`) is an ordinary Excel file: change it in Excel, and keep its
formulas to ones that Google Sheets and Numbers know too.

**Search engines find the guides only when** the door is open and `CELLR_SITE_URL` is set; without the address the sitemap is
empty and `robots.txt` keeps everyone out. After opening, add the site to Google Search Console and hand in `/sitemap.xml`
there. It shows which searches lead to which guide: the best list of what to write next.

## On your own computer

```bash
pnpm --filter @cellr/site dev      # builds, makes a local database, http://localhost:8787
pnpm --filter @cellr/site test     # the waitlist's rules, on a local database engine
```

Nothing here reaches Cloudflare. After a change to a page, stop and start again.

## The variables

**Build variables** (Cloudflare: the Worker, Settings, Build, Variables). All may stay unset.

| Name                       | Value                                           | Unset                                                |
| -------------------------- | ----------------------------------------------- | ---------------------------------------------------- |
| `CELLR_SITE_URL`           | `https://` and the host, nothing after it       | search engines are kept out, no link preview picture |
| `CELLR_LEGAL_NAME`         | the person or business responsible              | privacy, terms and support say "Draft"               |
| `CELLR_CONTACT_EMAIL`      | the address for questions and deletion requests | the same                                             |
| `CELLR_LEGAL_REGISTRATION` | a business registration number                  | the line is left out                                 |
| `CELLR_LABELS`             | a folder in `apps/site/labels/`                 | `own`                                                |

**The Worker's variables and secrets** (the Worker, Settings, Variables and Secrets; `keep_vars` keeps them when a new version
is deployed).

| Name                        | Value                                                                                            | Unset                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `SITE_URL`                  | the same address, for the links in the e-mail                                                    | the address of the request; the hourly round sends no e-mails |
| `MAIL_FROM`                 | `CELLR <name@domain>`, a domain verified in Resend                                               | no e-mails; signups are kept                                  |
| `RESEND_API_KEY` (secret)   | a key that may only send, for that domain only                                                   | the same                                                      |
| `PREVIEW_PASSWORD` (secret) | the password of the closed door, one for production and another for the preview                  | the door is closed for everyone                               |
| `ADMIN_PASSWORD` (secret)   | the password of `/admin`, long and hard to guess, one for production and another for the preview | `/admin` is closed for everyone                               |

Production and preview each get their own values, and their own Resend key
([PREVIEW-ISOLATION.md](review-environment/PREVIEW-ISOLATION.md) §3.8).

## The door

`DOOR` in `wrangler.jsonc` decides who gets in. Only the word `open` opens the site, and only in production; with anything else,
or without it, every request meets the password page (`worker/gate.ts`) and search engines are told to stay away. Without a
password nobody gets in. A cookie remembers the password for 30 days; a new password makes every cookie worthless.

To open the site, with the owner's yes, in one pull request: production's `DOOR` becomes `"open"` and its `run_worker_first`
becomes `["/api/*", "/admin", "/admin/*"]`, so that pages and pictures cost no Worker request. Both are needed: with only the second, the pages
would be public while the door says closed. To close it again, turn both back.

## The private preview

The Worker `cellr-website-preview`: the same code, its own database, always behind the door.
While no e-mail is set up, the screen after signing up shows a "Confirm (preview only)" button in place of the e-mail.

Set up once in Cloudflare:

1. D1: a database named `cellr-website-preview`, with **jurisdiction European Union** (only possible when it is made).
2. Workers Builds: connect the repository to the Worker, root directory `/`, build variables `NODE_VERSION` (22.23.4 or
   newer, Astro asks for it) and `SKIP_DEPENDENCY_INSTALL` (`1`), build command
   `pnpm install --frozen-lockfile --filter @cellr/site && pnpm --filter @cellr/site build`, deploy command
   `pnpm --filter @cellr/site exec wrangler deploy --env preview`.
3. The secrets `PREVIEW_PASSWORD` and `ADMIN_PASSWORD`.

A new migration is applied by hand, before the version that needs it:
`pnpm --filter @cellr/site exec wrangler d1 migrations apply DB --remote --env preview` (without `--env` for production).

## Going live

Only with the owner's yes. In this order:

1. **The domain** is bought and is a zone in Cloudflare.
2. **The wine names and labels.** The site shows eleven famous wines by name on bottles with CELLR's own label designs.
   Decide with a lawyer, or with the producers' permission, whether the names may be used like this. The producers' own labels
   go on the site only with their permission.
3. **Resend**: verify the domain (SPF, DKIM, DMARC), make a key that may only send.
4. **Who runs CELLR**: the name and the contact address, and a lawyer's look at privacy and terms.
5. **D1**: a database named `cellr-website`, jurisdiction European Union; apply the migrations.
6. **The Worker** `cellr-website`: variables and secrets as above, with a password of its own; Workers Builds on `main` with
   `pnpm --filter @cellr/site exec wrangler deploy`. Check that the door is closed in the version that runs; then the custom
   domain.
7. Sign up with an address of your own at Gmail, Outlook and iCloud: does the e-mail arrive in the inbox, do confirming and
   leaving work? Delete the test rows.
8. Open the site on a real iPhone and a real computer.
9. **Open the door** (above).

To go back: remove the custom domain from the Worker. The list stays.

**Costs.** Everything fits Cloudflare's free plan and Resend's free plan (100 e-mails a day, 3,000 a month; one site and one
app on the same Resend account share that). Pages and pictures cost no Worker request. More than 100 signups a day: the rest of
the e-mails go out the next day, or the owner chooses a paid plan.

## Facts to check before going live, and now and then

- **"Over 100,000 wines"**: the catalogue held 100,646 on 2026-12-04.
- **Drinking windows** (`src/scripts/wines.js`): published by critics, checked in December 2026.
- **"Open or wait?"** (`src/scripts/game.js`): the answers are for today. Bottles that must wait "until 2028" need a new line in 2028.
- **The guides** (`src/content/guides`): `checked` is the day a guide was last compared with its sources, and the page shows it. Each January:
  the advice per vintage ("for 2027") and the years in titles. Every few months: the prices in `cellartracker-alternatives`, and what
  it says CELLR cannot do yet.
- **The story's years**: 2019 to 2030 for the red. "Today" on the curve moves by itself.
