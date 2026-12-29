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
| Still signed in from an app version without this          | The language on the screen; it is saved                                             |
| The phone's language, or iOS's setting for CELLR, changed | The phone's new language; it is saved                                               |
| Changed elsewhere (website, another phone)                | The account's language                                                              |
| Chosen in Profile › Language                              | The choice; it is saved                                                             |

The website shows the language of the account to whoever is signed in (`features/account/locale-sync.tsx`), and the
browser's to everyone else. Onboarding saves the language on the screen there too.

**Why the screen wins once, at the update.** Before this, the app followed the phone and never compared it with the
account, so an account could say Dutch while its owner had read the app in English for months. The language somebody
reads every day says more than one that was stored once and never shown to them.

**Why nothing is written before the name.** An account that never got past onboarding is cleaned up (migration 0093),
and a language other than English counts there as a sign that the account was used.

## The special cases

- **Without internet**: the app shows the language it kept. A choice is shown at once, kept on the phone, and sent when
  there is a connection again; until then the website and new wine profiles use the previous one, and the screen says so.
- **Signing out** (or any other wipe) deletes what was kept: the app speaks the phone's language again, the website the
  browser's. A choice that was never saved goes with it.
- **Two people on one phone**: the record names the person. The next one gets the language of their own account.
- **An older app** keeps doing what it did: it follows the phone and does not correct the account. Its language screen
  does save, so a choice made there counts on the website and for the AI.

## Known limit

The account does not record whether its language was ever chosen on purpose. Somebody who chose Dutch on the website and
has an English phone is therefore read as "sees English", once, when the app is updated. Choosing Dutch again (in the app
or on the website) settles it for good.

## Adding a language

1. `packages/domain/src/languages.ts`: the list. The type checker then names most of what is missing.
2. The texts: `apps/web/messages/`, `apps/mobile-expo/src/i18n/messages/`, the words in the domain package (dishes,
   origins of facts), and the language's own name in both language screens.
3. The app's store settings (`supportedLocales` and `locales` in the app's config) and the generated names of countries
   (`apps/mobile-expo/scripts/region-names.mjs`).
4. The database: shared wine profiles accept only the languages in their check (migrations 0022 and 0039), so a new one
   needs a migration.
5. The guards that read what the AI wrote (`sommelier-check.ts`, `sommelier-serving-claims.ts`, `public-text.ts`) know
   English and Dutch words. In another language they would let through what they stop in these two.
