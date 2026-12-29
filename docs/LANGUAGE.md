# One language per person

What a person reads in CELLR is in the language of their account: the app, the website, and what the server or the AI
writes for them (wine profiles, the sommelier, price notes, notifications). Names stay as they are on the label:
producers, wines, appellations and grapes are not translated.

The account's language is `profiles.locale` (`Me.locale`, changed with `PATCH /me { locale }`). The languages CELLR
speaks are one list, `packages/domain/src/languages.ts`.

## Who decides

The app keeps, per person, what it shows, what the account last said and what the phone was set to
(`apps/mobile-expo/src/i18n/language.ts`, `decide`). Each time `GET /me` is really answered:

| Situation                                                 | Wins                                                                                |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A new account, no name yet                                | Nothing is sent. Onboarding saves the language on the screen together with the name |
| Signed in on this phone just now                          | The account's language                                                              |
| Still signed in from an app version without this          | The language on the screen; it is saved. Once per install                           |
| What the app kept is lost or unreadable                   | The account's language                                                              |
| The phone's language, or iOS's setting for CELLR, changed | The phone's new language; it is saved                                               |
| Changed elsewhere (website, another phone)                | The account's language                                                              |
| Chosen in Profile › Language                              | The choice; it is saved                                                             |

The website shows the language of the account to whoever is signed in (`features/account/locale-sync.tsx`), and the
browser's to everyone else. Onboarding saves the language on the screen there too.

**Why the screen wins once, at the update.** Before this, the app followed the phone and never compared it with the
account, so an account could say Dutch while its owner had read the app in English for months. The language somebody
reads every day says more than one that was stored once and never shown to them. An empty file
(`cellr-language-began`) says that this app has kept a language before; from then on a missing record is a lost one, and
the account wins.

**Why nothing is written before the name.** An account that never got past onboarding is cleaned up (migration 0093),
and a language other than English counts there as a sign that the account was used.

## The special cases

- **Without internet** the app shows the language it kept. Choosing another one needs a connection, like every other
  change. When the connection drops just then, the app speaks the chosen language all the same, says that the account
  did not get it yet, and sends it again by itself.
- **Signing out, or deleting the account** (or any other wipe) deletes what was kept: the app speaks the phone's language
  again, the website the browser's. A choice that was never saved goes with it.
- **Two people on one phone**: the record names the person. The next one gets the language of their own account.
- **An older app** keeps doing what it did: it follows the phone and does not correct the account. Its language screen
  does save, so a choice made there counts on the website and for the AI.

## Wine profiles

A household stores one main profile per wine and vintage (`vintage_insights`), and since migration 0101 a text in every
other language next to it (`vintage_profile_texts`); the profiles shared by every household are kept per language too. The
main one does not say which language it is in, so its own words tell: the small words every sentence has
(`packages/domain/src/profile-language.ts`; no AI, and nothing is done when it is not clear). When it is in another
language than the person's (`server/insights/service.ts`), they see, in this order:

1. the household's own text in their language;
2. the shared profile in theirs. It is free, and it is not stored for the household;
3. the main one, with "Written in Dutch" and a button to have it written in their language too. That is a normal, counted
   call. The new text is kept next to the other, for every member who reads that language. It never happens by itself, for
   one wine or for many.

When it is not clear which language the main one is in, the household's own text in theirs is still looked for and shown. If
there is none, the main one stays as it is and nothing is offered: it may well be theirs already.

A wish's card in the app chooses in the same order among the profiles of the nearest year. It only reads: it says "Written in
Dutch" where that is so, without the button.

So nobody's text is taken away, and a wine is paid for at most once per language in a household. What a wine is worth, when it
drinks well and its grapes in the lists come from the main profile, whoever looks. Merging two wines keeps every text, also a
second one in the same language, which then has no language with it; of those, the one stored as the reader's language is
shown first. An answer that arrives after such a merge never replaces the profile the merge put there: it is kept next to it.
When the wine itself is gone by then, or its producer was corrected, the answer is not kept: only the person who asked gets it,
once, and the page says so (`kept: false`). The texts go with the wine, the household, and a corrected producer
(`MIGRATIONS.md` §2v). The export has them all.

**A database without 0101** has one place per wine. The button is then only there for somebody who is alone in the household,
and the new text replaces the old. That is checked again right before: when somebody joined while it was being written, the
stored text stays, and only the answer to that tap shows the new one.

An older profile that is only filled in stays in the language it is in, so one text is never in two.

The saved copy for use without internet has the household's own text in the person's language, or else the main one; the
shared one comes when the page is opened with a connection.

## Not in the person's language yet

- The e-mail with the sign-in code is in every language at once (`supabase/templates/otp.html`): it is sent by Supabase,
  before CELLR knows who is signing in. A project shows it so once that file is pasted into its settings (`SETUP.md` §3,
  step 3).
- The sentence that says what a price rests on is stored once per look-up, in the language of whoever looked it up.

## Known limit

The account does not record whether its language was ever chosen on purpose. Somebody who chose Dutch on the website and
has an English phone is therefore read as "sees English", once, when the app is updated. Choosing Dutch again (in the app
or on the website) settles it for good.

## Adding a language

1. `packages/domain/src/languages.ts`: the list. The type checker then names most of what is missing.
2. The texts: `apps/web/messages/`, `apps/mobile-expo/src/i18n/messages/`, the words in the domain package (dishes,
   origins of facts, the small words of `profile-language.ts`), and the language's own name in both language screens.
3. The app's store settings (`supportedLocales` and `locales` in the app's config) and the generated names of countries
   (`apps/mobile-expo/scripts/region-names.mjs`).
4. The database: shared wine profiles accept only the languages in their check (migrations 0022 and 0039), so a new one
   needs a migration. The household's own texts (0101) take any language. The sign-in e-mail gets a few lines more.
5. The guards that read what the AI wrote (`sommelier-check.ts`, `sommelier-serving-claims.ts`, `public-text.ts`) know
   English and Dutch words. In another language they would let through what they stop in these two.
