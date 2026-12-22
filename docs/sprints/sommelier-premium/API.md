# Sommelier history · API (pull request B)

Exists only with the switch `sommelier_conversations`. Without it every route below answers 404 and
`POST /api/v1/sommelier` ignores `conversationId`. All routes need a signed-in person, act on their **active
household**, are `Cache-Control: no-store`, and take state-changing requests from the app's own origin only.

| Route                                                         | What                                                                                                                                                                                                                             | Model call                      |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `POST /sommelier` `{ messages, questionId, conversationId? }` | Asks. Without `conversationId` a new conversation begins; with it the question continues that conversation. The reply's `saved` holds `conversationId`, `messageId` and the `conversation` (title, pin, last use)                | one, as today; none on a replay |
| `GET /sommelier/conversations?cursor=&limit=`                 | A page of the history (default 30, at most 50): pinned first, then by last question. `next` is the cursor of the following page, `total` is on the first page, `retentionDays` is the configured retention (null: until deleted) | none                            |
| `GET /sommelier/conversations?q=`                             | Search (2 to 100 characters, literal text) in own titles, questions and answers' words: `{ results: [{ conversation, matchedIn, snippet }] }`                                                                                    | none                            |
| `DELETE /sommelier/conversations` `{ confirm: "delete-all" }` | Deletes every conversation in the active household: `{ deleted }`                                                                                                                                                                | none                            |
| `GET /sommelier/conversations/[id]?before=&limit=`            | The conversation and its newest exchanges (default 20, at most 50), oldest first; `nextBefore` pages back                                                                                                                        | none                            |
| `PATCH /sommelier/conversations/[id]` `{ title?, pinned? }`   | Rename (1 to 80 characters; the title is the person's from then on) and pin or unpin                                                                                                                                             | none                            |
| `DELETE /sommelier/conversations/[id]`                        | 204, also when it was already gone                                                                                                                                                                                               | none                            |
| `PUT /sommelier/feedback`                                     | Unchanged; also rates an answer in a history conversation                                                                                                                                                                        | none                            |
| `GET`, `DELETE /sommelier/conversation` (singular)            | For a screen loaded before the switch: `{ conversation: null }` and a no-op                                                                                                                                                      | none                            |

## Rules the routes rely on (and where each is enforced)

| Rule                                                                                  | Enforced by                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A person reaches only their own conversations, in a household they belong to          | The database functions (`auth.uid()` set by the server's `*_as_user` call from the verified session, membership, retention); routes pass no person id; no session may call the functions itself |
| An id that is not theirs is 404, the same as a missing, expired or other-household id | The functions raise one error (`P0002`); the repository maps it to `NOT_FOUND`; a malformed id is 404 before any read                                                                           |
| A question lands in the conversation it names                                         | `sommelier_record_exchange_v2` locks that row; the service checks it **before** the model is asked, so a refused question costs nothing                                                         |
| A question sent twice is answered once                                                | `sommelier_find_exchange` before the model; the writer's advisory lock and replay for two at once                                                                                               |
| The model hears one conversation only                                                 | The screen sends the last 10 turns of the open conversation (unchanged); the server adds nothing; its look-back (`shown`) reads the named conversation only                                     |
| No model call for history actions                                                     | Their code imports neither the sommelier nor the AI gateway (a test reads the files); e2e counts the fake model's calls                                                                         |
| No conversation words in logs                                                         | Failures are logged by code and ids only (tests assert the log holds no word of the request)                                                                                                    |
| Abuse                                                                                 | `chat` budget on questions (unchanged); `sommelier_search` 600 per hour; `sommelier_history` 300 changes per hour                                                                               |

## A screen from before the switch

A tab that was open when the switch went on asks without `conversationId`: each of its questions begins a new
conversation, and its "new conversation" button changes nothing. A reload gives it the history. Nothing is lost
either way.
