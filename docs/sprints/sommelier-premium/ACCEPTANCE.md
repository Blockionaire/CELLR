# Sommelier Premium · integration and acceptance (pull request E)

What was checked across the five pull requests, what the independent reviews found and what was done with it, how
the pictures were made, and the order in which the work can be released. Nothing here was run against staging or
production; the switch `sommelier_conversations` is off everywhere but the local test server 3106.

## 1. What holds the sprint

| Subject                                                        | Held by                                                                                         |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| The screen of before, switch off                               | every existing sommelier spec on the default server; `production-profile.spec.ts` (CI's secret) |
| V1 goldens, Interactive UX, Polish                             | unchanged suites; `sommelier-interactive*.spec.ts`, `sommelier-memory.spec.ts`                  |
| Row-level security, other person, other household              | `supabase/tests/99_sommelier_multi_conversations.test.sql`; `sommelier-history-api.spec.ts`     |
| Migration from 0046, retention, clean-up, concurrency          | the SQL tests and the upgrade and concurrency scripts of pull request A                         |
| Context: the model hears one conversation                      | `sommelier-history.spec.ts` (reads the fake model's calls)                                      |
| An answer never lands in another conversation                  | `sommelier-history.spec.ts`; unit tests of `history/store.ts`                                   |
| No model call for history actions                              | counted in `sommelier-history*`, `sommelier-premium-acceptance` and the stopwatch               |
| Address, back button, own tab                                  | `sommelier-premium-acceptance.spec.ts`                                                          |
| Search results after rename, pin, delete                       | `sommelier-premium-acceptance.spec.ts`                                                          |
| A failure in a conversation that was left; a conversation gone | `sommelier-premium-acceptance.spec.ts`                                                          |
| Long conversation, earlier messages, reader stays put          | `sommelier-premium-acceptance.spec.ts`                                                          |
| Question box: 0 px at 1280×800, 1440×900 and four phone widths | `sommelier-premium.spec.ts`; again with 22 answers in the acceptance spec                       |
| Keyboard, focus, names and roles (axe)                         | `sommelier-history.spec.ts`, acceptance spec                                                    |
| Windows High Contrast, issue 224                               | `sommelier-premium.spec.ts` (forced colours, with a negative control)                           |
| Performance and cost                                           | `sommelier-premium-perf.spec.ts` (on request), PERFORMANCE-AND-COST.md                          |
| Pictures and motion                                            | `sommelier-premium-gallery.spec.ts` (on request), §4                                            |

## 2. The independent reviews

Three reviewers that had not written the code read it: database and security, front end with UX and accessibility,
performance and cost. None found a blocker.

### Fixed

| Finding                                                                                      | Where    |
| -------------------------------------------------------------------------------------------- | -------- |
| Clean-up scanned row by row; no index on the person; the page cursor exposed a shared count  | A (0084) |
| A re-read that failed was tried again without end                                            | E        |
| Day headings differed between server and browser, and never moved after midnight             | E        |
| A question that failed after its conversation was left was silent and unreachable            | E        |
| A question in a conversation that expired or was deleted elsewhere gave a generic failure    | E        |
| Search results did not follow rename, pin, delete; a found conversation was counted twice    | E        |
| The back button and the sommelier's own tab could show another conversation than the address | E        |
| The header said "New conversation" for a conversation outside the loaded pages               | E        |
| Focus was lost after rename (blur), delete, hide and show                                    | E        |
| Turns were keyed by position (cards redrew when earlier messages came in)                    | E        |
| A send during a re-read could be overwritten; a list refetch could undo a delete             | E        |
| Start cards could be pressed while a question was on its way                                 | E        |
| Touch targets under 44 px (clear search, back to latest)                                     | E        |
| The answer's moment was hidden from screen readers                                           | E        |
| Copy: "delete all" did not say ratings are kept; three Dutch sentences; unused keys          | E        |
| The start card claimed a wine was "at the end of its window" when it could be past it        | E        |
| Layout shift on load (0.06): the "Counted" line was added by the browser                     | E        |
| The start screen opened scrolled to its end on a phone                                       | E        |

### Known and accepted (each is small, none leaks or loses data)

- (Settled 2026-12-22, MIGRATION-0084.md §6: the history's functions are no longer callable by a signed-in session;
  the server calls them as the person.) The clean-up job must run before the switch goes on.
- Pinned conversations have no maximum, and pinning does not exempt a conversation from expiry (owner decision D5).
- Search has no index (fine at 7 days; first thing to revisit with long retention) and its text is in the query
  string of a same-origin, `no-store` request.
- Rename and pin are two requests when done together; a reused question id from another conversation is a refusal.
- A conversation draws every answer it has loaded (PERFORMANCE-AND-COST.md §2).
- A person who scrolls before the page has come to life is taken to the newest message once.
- 11.6 KB (gzip) of the history and the redrawn chat is carried with the switch off (same component as the live
  screen; PERFORMANCE-AND-COST.md §2).

## 3. Motion and reference

UISTACKS-MATRIX.md lists every component, its reference, licence and how it was made: all of it is the project's
own code on the existing design system; no Pro source was copied, no dependency added. Every movement has a job
(arrival of the start screen, the sheet, a card opening, the way back to the newest message) and each has a still
form under `prefers-reduced-motion` (filmed, §4).

## 4. The pictures

`e2e/sommelier-premium-gallery.spec.ts` draws, with synthetic data and the fake model:

- the matrix: start screen, conversation, history, long conversation at 320, 375, 390, 430, 768, 1280 and 1440 px,
  in Dutch and English, in Maison and Noir (112 pictures);
- before and after: the same conversation without the switch (server 3104, which differs from 3106 in that switch
  only) at the same 28 combinations. The approved production profile is a CI secret and cannot be drawn locally;
- the states at 390 and 1280 px in both themes: card open, back to latest, row menu, rename, delete one, delete
  all, empty search, panel hidden, gone, failed with retry, waiting, busy elsewhere, offline, forced colours, empty
  cellar, empty history (62 pictures);
- three films: phone, desktop, and the phone again with reduced motion.

The pictures are not in the repository (it is public, and they are large). They are published as a private page
for the owner; the link is in the sprint's report.

## 5. Release order (nothing of this is done; each step needs the owner's go)

1. Decide D1 to D5 (§6). The switch must not go on before D1.
2. Merge 0080's pull request (#273), then the foundation pull request (A and B, replacing #225 and #226), then the screens (C, D and E, replacing
   #227 to #229; never C or D without E). With the switch off, production's screen and API are those of today.
   CI's production profile proves it on `main`, nightly and by hand, not on pull requests: run it by hand on the
   last branch before the first merge.
3. Apply migration 0084 by `docs/MIGRATIONS.md` §2e, last, after 0080, 0082 and 0083, staging first, then production. It is additive; the 7-day
   rule and every existing conversation stay as they are.
4. Confirm the clean-up job `sommelier-conversations-purge` is scheduled and has run (hard gate, MIGRATION-0084.md
   §4).
5. Set the retention the owner decided in `private.sommelier_retention`, and update the privacy statement (D3).
6. Turn the switch on in staging; walk the acceptance list; then for the owner's own account in production; then
   for everyone.
7. Roll back by turning the switch off: the screen of before returns at once. Conversations made meanwhile stay in
   the database, unseen, and expire by the retention rule; nothing needs to be migrated back.

## 6. Decisions that are the owner's

| #   | Decision                                            | Shipped default           | Recommended                                                                                |
| --- | --------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------ |
| D1  | How long a history conversation is kept             | 7 days after last use     | 24 months after last use (the owner prefers "until deleted"; see RETENTION-AND-PRIVACY.md) |
| D2  | Whether a rating outlives its deleted conversation  | yes, without words        | keep, and say so in the privacy statement                                                  |
| D3  | The privacy statement's wording for the history     | not changed               | update before the switch goes on                                                           |
| D4  | Order and moment of merges and of migration 0084    | nothing merged or applied | §5                                                                                         |
| D5  | Whether a pinned conversation is exempt from expiry | no                        | no while retention is short; revisit with D1                                               |

The component reference (UI Stacks) was used as visual inspiration only; no licence was bought and none is needed
for what was built (UISTACKS-MATRIX.md).
