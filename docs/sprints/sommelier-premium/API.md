# Sommelier history · API (pull request B)

Exists only with the switch `sommelier_conversations`. Without it every route below answers 404 before it reads
anything of the request, and `POST /api/v1/sommelier` ignores `conversationId` whatever it holds (an id, nonsense or
null), exactly as before the history. All routes need a signed-in person, act on their **active household** (read
once per request: every step of one request uses the same household), are `Cache-Control: no-store`, and take
state-changing requests from the app's own origin only.

| Route                                                                      | What                                                                                                                                                                                                                                                                                                                      | Model call                      |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `POST /sommelier` `{ messages, questionId, conversationId? }`              | Asks. Without `conversationId` a new conversation begins; with it the question continues that conversation. The reply's `saved` holds `conversationId`, `messageId` and the `conversation` (title, pin, last use)                                                                                                         | one, as today; none on a replay |
| `GET /sommelier/conversations?cursor=&limit=`                              | A page of the history (default 30, at most 50): pinned first, then by last question. `householdId` is the household it was read in (a delete from that screen sends it back). `next` is the cursor of the following page, `total` is on the first page, `retentionDays` is the configured retention (null: until deleted) | none                            |
| `POST /sommelier/conversations/search` `{ q, limit? }`                     | Search (2 to 100 characters, literal text; `limit` 1 to 50) in own titles, questions and answers' words: `{ results: [{ conversation, matchedIn, snippet }] }`. A POST, so the words are never in an address that is logged                                                                                               | none                            |
| `DELETE /sommelier/conversations` `{ confirm: "delete-all", householdId }` | Deletes every conversation in the household named, the one the screen showed: `{ deleted }`                                                                                                                                                                                                                               | none                            |
| `GET /sommelier/conversations/[id]?before=&limit=`                         | The conversation and its newest exchanges (default 20, at most 50), oldest first; `nextBefore` pages back. `before` is 1 to 100 (a conversation holds at most 100 exchanges)                                                                                                                                              | none                            |
| `PATCH /sommelier/conversations/[id]` `{ title?, pinned? }`                | Rename (1 to 80 characters; the title is the person's from then on) and pin or unpin (at most 50 pinned: 422 past that)                                                                                                                                                                                                   | none                            |
| `DELETE /sommelier/conversations/[id]` `{ householdId }`                   | 204, also when it was already gone; only a conversation of the household named                                                                                                                                                                                                                                            | none                            |
| `PUT /sommelier/feedback`                                                  | Unchanged; also rates an answer in a history conversation                                                                                                                                                                                                                                                                 | none                            |
| `GET`, `DELETE /sommelier/conversation` (singular)                         | For a screen loaded before the switch: `{ conversation: null }` and a no-op                                                                                                                                                                                                                                               | none                            |

### Answers a screen has to handle

| Status | When                                                                                                                                                                                                                                                                                                                                          |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 404    | The switch is off; a conversation that is not the person's own live one in the active household (missing, someone else's, another household's, expired: all alike)                                                                                                                                                                            |
| 409    | `POST /sommelier`: the `questionId` was already used for another conversation; or is still being answered after 15 s, or the request answering it ended without keeping it (both `retryable`: ask again). A delete naming a household the person belongs to that is not the active one (a screen of before a switch): nothing deleted; reload |
| 422    | A body or query that does not validate (a delete without `householdId`, `before` over 100, a search under 2 or over 100 characters, a 51st pin)                                                                                                                                                                                               |
| 429    | A budget is spent (below)                                                                                                                                                                                                                                                                                                                     |

## A question, step by step (with the switch on)

1. One of the person's `sommelier_keep` budget is spent, before anything is read for it.
2. `sommelier_begin_exchange` takes the question's key (the `questionId` the app chose), for this household and this
   conversation, in one locked step:
   - already answered and kept **in the conversation named** (no conversation named: the conversation that
     question began) → that answer is the reply; the model is not asked;
   - kept or being answered for **another** conversation or household → 409; a retry never lands elsewhere;
   - being answered by another request for the same conversation → the database names a ticket, and the server
     looks (`sommelier_await_exchange`, reads only: it never reserves again) every second, up to 15 times: kept
     meanwhile → that answer; that request's reservation gone (the sommelier failed, the conversation or the whole
     history was deleted, or it expired) → 409 "That question was not answered. Ask it again." (`retryable`), and
     nothing is asked, so a delete is never undone by a question that was waiting; still busy → 409 (`retryable`);
   - a conversation named that is not the person's own live one → 404, before anything is reserved;
   - otherwise → a reservation (a token, valid for two minutes).
3. The sommelier is asked (the `chat` budget, as today). If it fails, the reservation is given back at once.
4. `sommelier_record_exchange_v2` keeps the question and its answer **only with that token**: after "delete all" or a
   delete of the conversation in the meantime the token is gone, so the answer is given but not kept
   (`saved: null`); nothing is written back into a history the person just emptied. The same key kept meanwhile in
   another conversation (by the writer of before, after a rollback) is refused there too (`key_conflict`): an answer
   is never handed out as another conversation's. Whenever the answer is not kept (refused, or keeping failed), the
   reservation is given back at once.

The key is the app's; the database gives each question a primary key of its own and keeps the key beside it,
unique **per person**. Two people who send the same key are each answered and kept apart: nobody learns from a
refusal whether an id exists. A question of the conversation of before (migration 0046), kept before 0084 without a
key beside its id, is found by its id the same way, so a retry after the switch is not answered twice. With the
switch off the conversation of before is looked up by the key as well (`server/sommelier/repository.ts`, with a
fall-back to the id on a database without 0084): today's writer keeps the key as the question's id where nobody has
that id, so the app live before 0084 keeps finding its kept answers, and gives the question an id of its own where
somebody has; the key finds it either way, and the id it got says nothing to the person.

## Rules the routes rely on (and where each is enforced)

| Rule                                                                                  | Enforced by                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A person reaches only their own conversations, in a household they belong to          | The database functions (`auth.uid()` set by the server's `*_as_user` call from the verified session, membership, retention); routes pass no person id; no session may call the functions itself                                                                                                            |
| An id that is not theirs is 404, the same as a missing, expired or other-household id | The functions raise one error (`P0002`); the repository maps it to `NOT_FOUND`; a malformed id is 404 before any read                                                                                                                                                                                      |
| One request, one household                                                            | The server reads the active household once per request (`services.ts`): its first outcome (a household, none, a failure) is the request's; only a household change made through the same request forgets it. The database takes the conversation of before into the history only in the household asked in |
| A delete acts on the household the person saw                                         | The screen sends `householdId`; the server refuses a household the person belongs to that is not the active one (409); one they have left may be named, to erase what they kept there; the database deletes only in the household named                                                                    |
| A question lands in the conversation it names                                         | `sommelier_begin_exchange` checks it before the model is asked (a refused question costs no model call); `sommelier_record_exchange_v2` locks that row and needs the reservation for it                                                                                                                    |
| A question sent twice is answered once                                                | The reservation in `sommelier_begin_exchange` (one request answers, the others wait and get its answer); replay of the kept answer                                                                                                                                                                         |
| The model hears one conversation only                                                 | The screen sends the last 10 turns of the open conversation (unchanged); the server adds nothing; its look-back (`shown`) reads the named conversation only                                                                                                                                                |
| No model call for history actions                                                     | Their code imports neither the sommelier nor the AI gateway (a test reads the files); e2e counts the fake model's calls                                                                                                                                                                                    |
| No conversation words in logs                                                         | Failures are logged by code and ids only (tests assert the log holds no word of the request); search words travel in a POST body, never in a URL                                                                                                                                                           |
| Bounded work                                                                          | At most 200 messages per conversation, 1,000 conversations per person per household (the pinned included, and the conversation of before when it joins; at most 50 pinned), a page back at most 100 exchanges                                                                                              |
| Abuse                                                                                 | Per person per hour: `chat` on questions (unchanged); `sommelier_keep` 120 questions kept; `sommelier_read` 600 pages and conversations read; `sommelier_search` 600; `sommelier_history` 300 changes. None is spent with the switch off                                                                   |

## A screen from before the switch

A tab that was open when the switch went on asks without `conversationId`: each of its questions begins a new
conversation, and its "new conversation" button changes nothing. A reload gives it the history. Nothing is lost
either way.

## After a rollback (the switch off again)

The history stays in the database, untouched and unreachable: its routes answer 404 and questions go to the one
conversation of before, as before the history. One exception: `PUT /sommelier/feedback` rates any answer of the
person's own, also one kept in the history, because the feedback route does not know the switch (an id comes only
from a screen that showed the answer). It changes a rating, never a conversation, and nothing of the history becomes
readable through it.

The same key in both writers. A key is kept once per person, whichever writer keeps it first. Today's writer (an app
put back) refuses a key the person already used for a question of the history (`key_conflict`, 23505): the answer is
given, not kept. The history's writer refuses a key kept meanwhile by today's writer in another conversation, and
replays it when today's writer began a conversation with it and the reservation named none (that conversation joins
the history first): `supabase/tests/99_sommelier_multi_conversations.test.sql`.
