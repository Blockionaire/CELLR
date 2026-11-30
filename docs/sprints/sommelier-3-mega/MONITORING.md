# Sommelier V1+ — watching each part after it is switched on

Production-readiness finding P1-1: without this, the owner cannot tell per part whether something misbehaves. This
change adds **one structured log line per Sommelier answer**, and only while at least one V1+ part is named in
`CELLR_SOMMELIER`. With no part on, nothing is written and V1 (its answers and its log) is unchanged.

## The line

Event `sommelier_answer`, level `info`, one JSON object on one line (`apps/web/src/server/sommelier/parts/answer-log.ts`).

| Field         | Values                                           | Watches                                                       |
| ------------- | ------------------------------------------------ | ------------------------------------------------------------- |
| `parts`       | the parts on, fixed order, e.g. `check,annotate` | which configuration answered                                  |
| `mode`        | `chat`, `tonight`                                |                                                               |
| `source`      | `ai`, `basic`                                    | model answer or plain answer                                  |
| `reason`      | `ai-off`, `limit`, `ai-down`, null               | why there was no model answer                                 |
| `basic`       | the plain answer's kind, or null                 |                                                               |
| `check`       | `kept`, `trimmed`, `replaced`, null              | `check`: how often the model's words were cut or replaced     |
| `checkCodes`  | the check's codes, comma-separated, or null      | `check`: what it found (invented cellar facts, prices, shops) |
| `serving`     | `kept`, `trimmed`, `replaced`, null              | `annotate`: serving claims the cards contradict               |
| `annotations` | count                                            | `annotate`: cards that got the app's facts                    |
| `quantity`    | boolean                                          | `quantities`: bottles counted for a number of people          |
| `menuCourses` | count (0: not a menu)                            | `menu`: courses planned                                       |
| `fallback`    | boolean                                          | `fallback`: the engines answered because the model did not    |
| `cards`       | count                                            | wines shown                                                   |
| `ms`          | whole milliseconds                               | the answer's time, against the route's 60 s limit             |

**Never in it:** the question, a wine or producer, the answer's words, a household, user, vintage or any other id.
Every value is a fixed code, a boolean or a number; a test holds the field set and checks that question text, wine
names and ids do not appear (`service.test.ts`, "Sommelier V1+ monitoring").

**Volume:** exactly one line per answer, never more. Questions that reach the model are limited per person by the chat
rate limit (60 an hour, fails closed); an answer without the model writes the same single line. A line is about 300
bytes. Nothing is written for a deployment with no part on.

**Cost** stays where it is: every model call has its `ai_usage` row (task `sommelier_chat`, tokens, cost). The log
says which answers were menus (`menuCourses > 0`); the menu's cost criterion is read from `ai_usage` for the same
period. A separate usage task for menus was rejected: a task that is not listed in `ai/budget.ts` is closed by default,
so menus would lose their model.

## What the owner looks at, per phase

In the hosting provider's runtime logs (Vercel: the project's Logs, filter on the text `"event":"sommelier_answer"`),
or a log drain if one is configured. How long runtime logs are kept depends on the hosting plan and is **not verified
here**: without a drain, look daily, or connect a drain before the first activation.

| Part         | Number to watch                                                    | Proposed stop signal (owner decides; see `PRODUCTION_READINESS.md`)       |
| ------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `check`      | share of `check = replaced`, and of `trimmed`; `checkCodes` counts | `replaced` far above the paid run's rate; any rise of invented-fact codes |
| `annotate`   | share of `serving = trimmed/replaced`; `annotations > 0`           | contradicted claims well above the probe set's rate                       |
| `quantities` | share of `quantity = true` among questions that name people        | user reports of wrong bottle counts                                       |
| `menu`       | `menuCourses` distribution; p95 `ms`; menu cost from `ai_usage`    | a menu over the cost criterion (≤ 1 call, ≤ 1.5 × a V1 question)          |
| `fallback`   | `fallback = true` count against `reason`                           | any use before the wine professional's approval (it must be off)          |
| all          | `reason = ai-down` share; p95 `ms` against 60 s                    | answers near the route limit; a jump in `ai-down`                         |

Rollback of any part is removing its name from `CELLR_SOMMELIER` and redeploying; answers kept with a part on still
draw after it is off (the screen draws what the answer carries), and no migration is involved.

## The budget guard: `ai_budget_unguarded`

The platform AI budget fails open for the five existing tasks, the sommelier included: when the budget **cannot be
checked** (database or hold function unavailable) or **none is configured**, the call goes ahead, bounded only by each
person's rate limit (`apps/web/src/server/ai/budget.ts`). That behaviour is kept. Such a call now writes a warning:

| Field        | Values                                                     |
| ------------ | ---------------------------------------------------------- |
| `event`      | `ai_budget_unguarded` (level `warn`)                       |
| `task`       | the AI task (`sommelier_chat`, …), or `unlisted`           |
| `cause`      | `unchecked` (the check failed), `unconfigured` (no budget) |
| `outcome`    | `went-ahead` (an open task), `refused` (any other task)    |
| `suppressed` | how many such calls were not logged since the last line    |

At most one line per task and cause every 10 minutes per server instance; the rest are counted in `suppressed`. No
request, estimate, error text or id. **Any** `unconfigured` line in Production means the daily and monthly budget
variables are missing there; any `unchecked` line means calls were made that the budget did not count. Both are
reviewed the same day during an activation phase.
