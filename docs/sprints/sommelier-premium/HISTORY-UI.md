# Sommelier history · the screen (pull request C)

Only with the switch `sommelier_conversations`. Without it `/sommelier` is the screen of before: the page passes
no `history`, and none of the code below runs.

## What the person gets

| Where            | What                                                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop (≥ lg)   | A panel beside the chat: new conversation, search, pinned conversations, then the rest by the day of their last question. It closes and opens (remembered on the device, `localStorage`).               |
| Phone and tablet | The same panel in the app's `Sheet`, behind a button in the page's header; "new conversation" is a second button there, so it is one tap away without opening the sheet.                                |
| A row            | Opens the conversation. Its menu: rename (in place; Enter keeps, Escape leaves), pin or unpin, delete (after a confirmation that says what goes and what stays).                                        |
| Search           | In own titles, questions and answers' words, 250 ms after typing stops, from two characters; the words found are marked.                                                                                |
| The foot         | Who can see the conversations and for how long (`retentionDays` of the list; nothing is hard-coded), and "delete all", after a confirmation.                                                            |
| The address      | `/sommelier?c=<id>` names the open conversation: a reload or the back button opens the same one. An id that is not the person's own shows "no longer exists", whatever the reason.                      |
| Keys             | Arrow Down from the search box enters the list; Arrow Up and Down, Home and End move; Enter opens; F2 renames; each row's menu is one Tab further and is the menu pattern of `ui/menu.tsx`.             |
| States           | Loading (skeleton rows, a chat skeleton), empty, failed with "try again", offline (a line; what was loaded stays), a conversation that cannot be opened, a question on its way in another conversation. |

## How it holds its state

Everything is in the query cache (`history/store.ts`), like the one kept conversation before it, so it is cleared
with the cache when the person changes household.

| Key                              | Holds                                                                                      | Read from the server                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `["sommelier","conversations"]`  | The list, in pages of 30                                                                   | With the page (first page); again when the app comes back into view; "show more" for the next page       |
| `["sommelier","thread", id]`     | One conversation's turns (newest 20 exchanges, "show earlier messages" for more)           | When it is opened and not held; again only when the list shows a later question than the turns on screen |
| `["sommelier","thread","new:…"]` | A conversation that has no id yet (nothing was asked, or the first question is on its way) | Never                                                                                                    |
| `["sommelier","active"]`         | Which conversation is open                                                                 | Never                                                                                                    |

Requests per action: opening the page 0 (the list and the named conversation come with it); opening a
conversation 1, or 0 when it is held; search 1 per pause in typing; rename, pin, delete 1 each, the list is
changed in place and not read again; a question 1, as before. None of them asks the sommelier or a model.

## An answer never lands in another conversation

A question remembers where it was asked (`askedIn`, the cache key at the moment of sending) and its
`conversationId`. Its answer is written there, not to what is open when it arrives. A first question has no id
yet: its turns are held under a local name, and when the answer comes back with the id the server gave, the turns
move under that id (`keptIn`), the open conversation follows only if it is still that one, and the list shows it
on top. One question is on its way at a time, as before: in another conversation the question box says so and
waits. A conversation with a question on its way cannot be deleted from the screen (and the database decides the
race if another device tries: `scripts/db-sommelier-conversations-concurrency.sh`).

## Shared parts that changed

- `ui/sheet.tsx`: the page's scroll lock is counted, and a sheet ignores the `cancel` and `close` of a sheet
  opened inside it. Both only matter for a sheet opened from a sheet (the confirmation from the phone's history),
  which did not exist before; a single sheet behaves as it did.
- `lib/api.ts`: `api.delete` can carry a body (`{ "confirm": "delete-all", householdId }`), and `api.post` takes a
  `signal` (search is a POST, cancelled when a newer one replaces it).

## After the security review of the foundation (#271)

- Search sends its words in the body of `POST /sommelier/conversations/search`, never in an address.
- A delete (one, or all) sends the household the list on screen was read in (`householdId` of the list's first
  page). After a switch of household in another tab the server refuses it (409): nothing is deleted, the screen
  says so, and the list is read again.
- A question whose id the history already holds for another conversation (409, not retryable) is offered again as a
  new question; one still being answered elsewhere (409, retryable) is retried with the same id, so it gets that
  answer.
- `features/sommelier/hooks.ts`: `updateChat` and `useRateAnswer` take the cache key of the conversation; left
  out, the one kept conversation, as before.

## Tests

- `history/store.test.ts`: order, groups by calendar day, list changes in place, turns of a kept conversation,
  and the four cases of "where does this answer belong".
- `e2e/sommelier-history.spec.ts` (server 3106, phone and desktop): several conversations side by side, resume,
  reload, context of one conversation only, rename, pin, search, delete, delete all, model calls counted; an
  answer that arrives while another conversation is open; a guessed id; the keyboard and the closing panel.
- Unchanged and green with the switch off: `e2e/sommelier-memory.spec.ts`, `e2e/sommelier-interactive.spec.ts`.

## Left for pull request D

The header and the conversation's title, the start screen with recent conversations, the composer docked on a
desktop, the date and time on historic answers (`Turn.at` is already carried), motion, and the visual matrix.
