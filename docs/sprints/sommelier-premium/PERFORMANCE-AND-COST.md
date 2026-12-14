# Sommelier Premium · performance and cost

What the history and the redrawn screen cost: in the browser, on the server, in the database and at the model.
Everything here is measured on the production build against the local stack with synthetic data, or derived from
the code; nothing is a production observation. Reproduce with:

```bash
pnpm build
cd apps/web
SOMMELIER_PERF=1 PERF_OUT=/some/dir pnpm exec playwright test sommelier-premium-perf --project=desktop --workers=1 --trace off
```

Lab numbers from one machine: a phone-sized screen, a shaped network (150 ms latency, about slow 4G) and a CPU four
times slower. They compare the screen with the switch `sommelier_conversations` off and on in the same build. They
are not field numbers.

## 1. The model: nothing changes

|                                                        | Before         | With the history                                       |
| ------------------------------------------------------ | -------------- | ------------------------------------------------------ |
| Model calls per question                               | one            | one (none on a replay of the same question id)         |
| Model calls to list, open, search, rename, pin, delete | not applicable | **none** (counted in e2e against the fake model: 0)    |
| Model calls to make a title                            | not applicable | none: the title is cut from the first question in SQL  |
| Context sent with a question                           | last 10 turns  | last 10 turns **of the open conversation**, same limit |
| A question in a conversation that is gone              | not applicable | refused before the model is asked (e2e: 0 calls)       |
| Models, budgets, context limits                        |                | unchanged                                              |

Tokens per question therefore have the same ceiling as today. Resuming an old conversation sends at most the same
10 turns a continuous one would.

## 2. The browser

### Script weight (from the build's manifests, gzip level 9)

| Route        | `main` | This sprint, switch off or on | Difference           |
| ------------ | ------ | ----------------------------- | -------------------- |
| `/sommelier` | 370.7  | 382.3 KB                      | +11.6 KB (+3.1 %)    |
| `/tonight`   | 369.7  | 381.1 KB                      | +11.4 KB (shared UI) |
| Home         | 359.9  | 360.2 KB                      | +0.3 KB              |

The history and the redrawn chat live in the same component as the screen of before, so their script is carried
with the switch off too. Fetching the history's panel as a chunk of its own was tried: it saves 3 KB with the
switch off, but with the switch on the whole chat then waits for that chunk before it comes to life (typing in the
first moment was lost in the tests), so it was taken out again. Splitting the chat component in two would remove
most of the 11.6 KB; that is a refactor of the live screen and was left out on purpose (MASTER_PLAN §4.5).

### Loading `/sommelier` (signed in, scripts cached, 5 runs, median)

|                               | Switch off (kept conversation, 3 exchanges) | Switch on (12 conversations, open one of 3 exchanges) |
| ----------------------------- | ------------------------------------------- | ----------------------------------------------------- |
| Largest contentful paint      | 700 ms                                      | 704 ms                                                |
| Cumulative layout shift       | 0                                           | 0                                                     |
| Main thread blocked (over 50) | 185 ms                                      | 190 ms                                                |
| API requests from the page    | 0                                           | 0 (list and conversation come with the page)          |

A layout shift of 0.06 was found here and fixed: the "Counted …" line of an interactive answer was added by the
browser and pushed the answers below it. The server now keeps the line's place.

### The history's actions (phone, shaped network, 5 runs)

| Action                                            | Median | Requests | Model calls |
| ------------------------------------------------- | ------ | -------- | ----------- |
| Open the history (first 30 already with the page) | 195 ms | 0        | 0           |
| Next page of the history                          | 559 ms | 1        | 0           |
| Search (after the 250 ms pause)                   | 533 ms | 1        | 0           |
| Open a conversation of 22 exchanges, not read yet | 815 ms | 1        | 0           |
| Earlier messages                                  | 803 ms | 1        | 0           |
| Open that conversation again (held on screen)     | 747 ms | 0        | 0           |

About 300 ms of each request is the shaped network (two times 150 ms). Opening a held conversation makes no
request; its 0.7 s on a four times slower CPU is the drawing of 22 answers with their cards (about 4,000 elements).

Known and accepted for now: a conversation draws every loaded answer. At most 20 exchanges load at once and more
only on request, so the first drawing is bounded; a person who pages far back in one conversation pays for it. If
field numbers show it, the remedy is `content-visibility` on answers out of view, not a new architecture.

## 3. The server and the database

Each history route is one request and one database function (API.md): the function checks the person, the
household and the retention itself, so there is no second round trip for authorisation. A question costs what it
cost before plus one check that the named conversation exists (before the model is asked).

| Action              | Function                         | Reads                                                |
| ------------------- | -------------------------------- | ---------------------------------------------------- |
| List (page of 30)   | `sommelier_list_conversations`   | index `sommelier_conversations_history_idx`, 31 rows |
| Open                | `sommelier_get_conversation`     | one conversation, its newest 20 exchanges by index   |
| Search              | `sommelier_search_conversations` | the person's own messages, no index (see below)      |
| Rename, pin, delete | one row by primary key           |                                                      |
| Clean-up            | `sommelier_purge_expired`        | set-based, by `sommelier_conversations_expiry_idx`   |

Search reads every message of the person in the household. At 7 days of retention that is a few dozen rows. With
"until deleted" it grows with the person's history. That size was not measured here; it is the first query to
revisit (a trigram index) if retention becomes long. It is rate-limited (600 per hour per person).

## 4. Storage

Measured in the local database (`pg_column_size`, synthetic conversation of 10 exchanges, one wine card per answer):

| Row                                | Bytes    |
| ---------------------------------- | -------- |
| Conversation                       | 151      |
| Question                           | 152      |
| Answer with one card and its facts | 1,232    |
| One exchange                       | ≈ 1.4 KB |

With row headers, indexes and answers that carry two or three cards, **2 KB per exchange** is used below.

Assumptions, stated because the result is only as good as they are:

- _Typical_: half of the people use the sommelier in a month; those who do ask 20 questions. That is 20 KB per
  person per month.
- _Heavy_ (the independent review's upper bound): everybody asks 60 questions a month: 120 KB per person per month.

| Retention               | People  | Typical         | Heavy          |
| ----------------------- | ------- | --------------- | -------------- |
| 7 days (today's rule)   | 1,000   | 5 MB            | 30 MB          |
|                         | 10,000  | 50 MB           | 300 MB         |
|                         | 100,000 | 0.5 GB          | 3 GB           |
| 24 months, then deleted | 1,000   | 0.5 GB          | 2.9 GB         |
|                         | 10,000  | 4.8 GB          | 29 GB          |
|                         | 100,000 | 48 GB           | 288 GB         |
| Until deleted, per year | 1,000   | +0.24 GB a year | +1.4 GB a year |
|                         | 10,000  | +2.4 GB a year  | +14 GB a year  |
|                         | 100,000 | +24 GB a year   | +144 GB a year |

Money: database storage is billed per GB per month by the host. The price is not recorded here (it changes, and
the hosted plan is not something this repository can prove); multiply the table by the current price before
deciding. The order of magnitude is the point: 7 days is free in practice at any size, 24 months is small until
tens of thousands of people, and "until deleted" has no ceiling.

What retention costs besides storage is in RETENTION-AND-PRIVACY.md: the longer personal conversations are kept,
the more there is to protect, export and delete.

## 5. What was not measured

- Field Core Web Vitals: the switch is off in production.
- The real database host: timings of the functions under production load and with production-sized tables.
- Windows High Contrast and screen readers are checked by tests (forced colours, axe, roles and names), not by a
  person with the real tools.
