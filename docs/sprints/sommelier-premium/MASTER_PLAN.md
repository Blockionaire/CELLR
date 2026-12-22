# Sommelier Premium Experience · master plan

One integrated sprint that combines **Sommelier Persistent Conversations & Chat History** with **Redesign 2.0
phase 4b (Sommelier)**. This file is the plan of record: scope, architecture, pull requests, dependencies, the
owner's open decisions and the acceptance criteria. Written 2026-12-14 on `main` at `f776f7a`.

## 1. Preflight (verified 2026-12-14)

| Checked                         | Result                                                                                                                                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `main`                          | `f776f7a` (pull request 221, production-equivalent CI). Polish pull requests 220 and 219 are merged; `HANDOVER-REDESIGN.md` confirms the Sommelier files are free for phase 4                                                                    |
| Conversation store today        | Migration 0046: one conversation per person (`unique (user_id)`), alive 7 days after its last question, replaced on "new conversation", at most 100 messages, feedback without words                                                             |
| Migration numbers               | Written as 0069. Renumbered to **0081** (`20261231000081_…`) on 2026-12-22: `main` holds applied migrations up to 0079 and 0080 is reserved                                                                                                      |
| Open pull requests on Sommelier | #94 to #106 (Sommelier 3.0 drafts and V1+ S11): none changes `sommelier_conversations`, `conversation.ts`, `repository.ts` or the screen's composer. Their migrations (0051 to 0053) are stale numbers of their own and are not ours to renumber |
| Redesign 2.0                    | Phases 0 to 2b merged; 2c and P3 in review; phase 3 and 4 "not started" (`ROUTE-REGISTER.md`). Nobody has started on `/sommelier`                                                                                                                |
| Backlog issues                  | #222 (e2e shards, flaky `scan.spec.ts:512`) and #223 (four CI profile rules): out of scope unless they block. #224 (forced colours): **in scope**                                                                                                |
| UI Stacks                       | Index and licence page read again on 2026-12-14. Every chat component is Pro: inspiration only. Free components are MIT. This sprint adopts **no source** (§7)                                                                                   |
| Local tooling                   | Postgres 16 (`pnpm db:test`), the local stack (PostgREST plus mock auth and a fake model) and Chromium are available, so migrations and e2e run locally. No Docker: the real Supabase stack runs in CI only                                      |

## 2. Division of work with the Redesign workstream

This sprint takes over **the Sommelier part of phase 4** (route `/sommelier`). Everything else stays where it is.

| Area                                                                                                         | Owner                | Note                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/sommelier`: screen, composer, messages, start screen, history, interactive answer cards                    | **this sprint**      | `features/sommelier/**`, `app/(app)/sommelier/{page,loading,sommelier-loading}.tsx`                                                                                                  |
| `ui/disclosure.tsx`, `ui/range.tsx` (handover item 5), forced colours in `ui/charts/drink-window.tsx` (#224) | **this sprint**      | Named in `HANDOVER-REDESIGN.md`; phase 3 keeps the chart's design, we only add the forced-colours rule                                                                               |
| Scanner, adding a bottle, Purchase check (`/sommelier/purchase-check`)                                       | Redesign phase 4     | Untouched. The entry card to the Purchase check on the start screen keeps its link and test id                                                                                       |
| Tonight (`/tonight`)                                                                                         | Redesign phase 4     | It renders the shared `SommelierChat`. It inherits the restyled message and composer parts; its own page, budget row and behaviour are not redesigned here, and its specs stay green |
| Cellar, wine page, racks (phase 3), Home (2c), translations (P3), phases 5 to 7                              | Redesign             | Untouched. P3 changes how message namespaces reach the browser: whichever merges second rebases `page.tsx`                                                                           |
| Sommelier 3.0 and V1+ drafts (#94 to #106)                                                                   | their own workstream | No file of theirs is changed; the AI service (`service.ts`, prompts, engines) is not touched by this sprint                                                                          |

`ROUTE-REGISTER.md` and `HANDOVER-REDESIGN.md` record this division (pull request D).

## 3. Scope

In: workstreams A to G of the brief. Out, and staying out: a new AI architecture, streaming, a model or budget
change, activation of any switched-off module (check, menu, fallback, engine), commercial limits, any merge, deploy,
staging or production migration, any production variable.

## 4. Architecture

### 4.1 One store, two kinds of conversation

No second storage structure. `sommelier_conversations` gets a `kind`:

- `single` (the default, and every row that exists today): exactly migration 0046's conversation. One per person,
  7 days, replaced by "new conversation". The existing policies, `sommelier_record_exchange` and the hourly purge keep
  working on these rows only.
- `multi`: a conversation of the history. Any number per person per household, with `title`, `title_source`
  (`auto` | `manual`) and `pinned_at`.

`unique (user_id)` becomes a partial unique index on `single` rows. Everything else in 0081 is added.

**Why `multi` rows are read through functions and not through row-level security.** The application that runs today
reads `sommelier_conversations` directly and expects at most one row (`maybeSingle`), and "new conversation" deletes
every row of the person. If `multi` rows were visible to those statements, a rollback of the application (or the
switch going off) would break the chat and could delete a person's whole history. So the existing policies are
narrowed to `single`, and `multi` rows are reached only through `security definer` functions that take the person
from `auth.uid()` and check membership and retention themselves. No session may call them: the app's server runs
them as the person, through their `*_as_user` calls (service role only, as 0077 does for the functions 0078 closed).
The service role alone writes messages, as today.

### 4.2 Functions (migration 0081)

| Function                                                              | Caller       | What                                                                                                                                                                                              |
| --------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sommelier_record_exchange_v2`                                        | service role | Stores a question and its answer in the chosen conversation, or starts one (title from the question), only with the reservation's token. One writer per person (advisory lock); the row is locked |
| `sommelier_list_conversations`                                        | the server   | A page of their conversations in one household: pinned first, then by last activity (keyset cursor). Adopts a live `single` conversation into the history on the way                              |
| `sommelier_get_conversation`                                          | the server   | One conversation and a page of its exchanges (newest page first, backwards by `seq`) with their ratings                                                                                           |
| `sommelier_search_conversations`                                      | the server   | Their own titles, questions and answer texts, with a short snippet                                                                                                                                |
| `sommelier_begin_exchange`, `sommelier_release_exchange`              | the server   | Before the model: the kept answer of a retry, or a reservation of the question's key (busy, or a conflict for another conversation), so a question is never answered or paid for twice            |
| `sommelier_rename_conversation`, `sommelier_pin_conversation`         | the server   | Idempotent; a manual title is never overwritten                                                                                                                                                   |
| `sommelier_delete_conversation`, `sommelier_delete_all_conversations` | the server   | Idempotent, in the household named; the same answer whether or not the id existed; reservations there go with them                                                                                |
| `sommelier_set_feedback` (replaced, same signature)                   | the person   | Unchanged for `single`; also rates an answer in a live `multi` conversation                                                                                                                       |
| `sommelier_purge_expired` (replaced, same signature)                  | pg_cron      | Unchanged for `single`; deletes `multi` conversations past their retention or whose person left                                                                                                   |

An id that is not the caller's own live conversation in that household is always `not_found`: the same answer for
a missing id, someone else's id, another household's id and an expired one.

### 4.3 Retention is configuration

`private.sommelier_retention (tier, inactive_days)`: `inactive_days` null means "until the person deletes it".
`private.sommelier_retention_days(user)` returns the value for a person; today that is the `default` tier for
everyone, and a later migration can map a plan to a tier without touching any caller. **0081 ships
`default = 7`**: until the owner decides (§8, D1), a conversation of the history lives exactly as long as today's.
`single` conversations never read this table: with the switch off the 7 days are literally the code of 0046.

### 4.4 Application

- **Switch** `sommelier_conversations` in `CELLR_FEATURES`, named-only (never part of `all`), off by default. Off:
  the service, the routes and the screen behave as today (the new routes answer 404). On: the chat service uses the
  v2 functions.
- **API** (`/api/v1/sommelier/…`, `API.md`): `GET conversations` (list), `POST conversations/search`,
  `DELETE conversations` (all, with an explicit confirmation field and the household), `GET | PATCH | DELETE
conversations/[id]` (delete with the household); `POST /sommelier` takes an optional `conversationId`. `conversation` (singular) and `feedback` stay.
- **AI context** is what it is today: the last 10 spoken turns the screen sends, from the open conversation only.
  The screen holds each conversation under its own cache key, an answer is written to the conversation its
  question was asked in (by id, never "the open one"), and the server's own look-back (`shown`) reads the
  conversation named in the request. No limit is raised.
- **No AI call** for opening, listing, searching, titles, renaming, pinning or deleting: none of those paths can
  reach the model (they do not import it), and a test holds that.
- **Titles** are derived in the database from the first question (whitespace collapsed, cut on a word at 60
  characters). No model.

### 4.5 Screen

`sommelier-screen.tsx` (1,044 lines) is split: `chat/` (composer, message list, answer, start screen, waiting),
`history/` (panel, list, search, row menu, rename, delete) and the screen that composes them. Desktop: a
collapsible history panel beside the conversation, the composer docked at the foot of the conversation pane (this
is what ends the 48 px jump of handover item 4). Phone: the history is a sheet; the composer stays above the
bottom bar. Design System 2.0 tokens and primitives only; motion in CSS with the existing tokens.

As built in pull request C (details: `HISTORY-UI.md`), with two deviations from the paragraph above:

- The phone's history is the existing `Sheet` (from the bottom, the native dialog, drag to close), not a new
  drawer from the left edge: no new primitive, the same gesture as every other sheet of the app, and the list is
  under the thumb.
- `history/` is new in C; the `chat/` split of `sommelier-screen.tsx` moves to D, where those parts are redrawn
  anyway. C touches the chat only where a conversation of the history differs from the one kept conversation.

## 5. Pull requests

Stacked, each reviewable on its own; each is green on its own.

| PR  | Branch                                  | Content                                                                                                                                                                      | Depends on |
| --- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| A   | `claude/project-thread-0jbf85`          | This plan, migration 0081, database tests (permissions, isolation, retention, concurrency, upgrade), generated types, the switch, repository and privileged writer, register | `main`     |
| B   | `claude/sommelier-premium-b-api`        | Chat service in multi mode, routes, schemas, context isolation, unit and route tests                                                                                         | A          |
| C   | `claude/sommelier-premium-c-history`    | History panel and sheet, list, search, menus, rename, pin, delete, state per conversation, e2e server 3106                                                                   | B          |
| D   | `claude/sommelier-premium-d-redesign`   | Branding "CELLR Sommelier", start screen, composer, messages, interactive cards, motion, #224, handover items 4 and 5, `/design` gallery                                     | C          |
| E   | `claude/sommelier-premium-e-acceptance` | Integrated e2e, performance and cost measurements, visual matrix, release protocol, register, documentation                                                                  | D          |

Deviation from the brief's proposal, with the reason: the repository and the privileged writer are in A (as the
brief lists "repositories" there) but are not called until B, so A changes no behaviour at all. C before D because
the redesign's layout (pane, docked composer) is built around the history panel; doing D first would restyle a
layout that C replaces.

## 6. Tests

Database: `supabase/tests/99_sommelier_multi_conversations.test.sql` (grants, isolation per person and per
household, guessed ids, search, pagination, retention per tier, adoption, rename, pin, delete, feedback after a
delete, the old function and policies on `single` rows next to `multi` rows) and a concurrency script
(`pnpm db:test:sommelier-conversations`). Unit: service, repository, routes, hooks' state functions, components.
End to end on a new server 3106 (interactive plus conversations): history on phone and desktop, keyboard, switching
during a pending question, offline and errors, forced colours, reduced motion, axe in both themes. Unchanged and
green: V1 goldens, every `sommelier-*` spec, the production-equivalent profile (the profile is not changed; the new
switch is added to its "known modules" as off).

## 7. UI Stacks and provenance

Reference only. Components looked at, licence, what is taken as an idea and how CELLR builds it: the matrix in
`UISTACKS-MATRIX.md` (pull request D), with `REFERENCE-REGISTER.md` and `PROVENANCE.md` updated. No Pro source, no
new licence, no new runtime dependency.

## 8. Decisions for the owner (before production activation, not before the pull requests)

| #   | Decision                                                                                                 | Default in the code                                                       |
| --- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| D1  | Retention of history conversations: until deleted, or a fixed number of days without use                 | 7 days without use, as today (`private.sommelier_retention`)              |
| D2  | What a deleted conversation leaves behind: ratings (no words) stay as today, or go with the conversation | They stay (0046's rule), and go with the account                          |
| D3  | The privacy statement and in-app wording once D1 is taken                                                | The screen says what the configured retention is; no promise is hardcoded |
| D4  | Merge order and the moment of the production migration and the switch                                    | Nothing is merged, migrated or switched on                                |

The analysis behind D1 and D2 (GDPR, storage, cost) is `RETENTION-AND-PRIVACY.md` (pull request A).

## 9. Acceptance criteria

1. With the switch off, every existing Sommelier test passes unchanged and the 7 days are intact.
2. With the switch on: several conversations, resume, rename, pin, delete one, delete all, search, paging, sync
   between devices; an answer never lands in another conversation than its question.
3. No conversation, title, count or snippet of another person or household is reachable by any function or route.
4. Handover item 4: 0 px movement of the composer (measured at 1280 × 800 and 1440 × 900); item 5: no prop without
   a caller or a test; #224 fixed and checked with forced colours.
5. "CELLR Sommelier" everywhere a person reads the name, in Dutch and English; no technical name changed.
6. No added AI call and no more context tokens per question than today; storage, queries, bundle and web vitals
   measured and recorded.
7. `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, `pnpm db:test`, `pnpm db:types:check`, the
   register tests and the touched e2e specs green; register version and inventory updated in every pull request.
8. A private screenshot gallery with before and after, the visual matrix and short recordings.
