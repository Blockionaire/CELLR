# Retention and privacy of the sommelier's history · analysis for the owner's decision

The owner's product preference: conversations stay until the person deletes them, so the Sommelier becomes a
permanent personal assistant. This file sets out what that means, what the code does until a decision is taken, and
the two decisions asked for (D1, D2 in `MASTER_PLAN.md` §8). It is an engineering analysis, not legal advice; the
privacy statement is the owner's document.

## 1. What is stored

| Data                                                 | Where                           | Personal data                                                     | Leaves the database to                                                                                           |
| ---------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| The person's questions (up to 800 characters each)   | `sommelier_messages.content`    | Yes, free text: may hold names, guests, health or diet, occasions | The AI provider, as part of the last 10 turns of the open conversation, when a new question is asked (unchanged) |
| The answers, with the cards' facts of that moment    | `sommelier_messages.answer`     | Yes (about the household's cellar)                                | The same                                                                                                         |
| Title (from the first question, or the person's own) | `sommelier_conversations.title` | Yes                                                               | Nowhere                                                                                                          |
| Rating per answer, model, kind of question           | `sommelier_feedback`            | Yes (linked to the person), no words                              | Nowhere                                                                                                          |

Nothing of this is written to logs or analytics: the server logs ids and codes only, and the two analytics events of
the chat carry the answer's source and nothing else. Tests hold both.

## 2. What changes with "until deleted"

| Aspect (GDPR)                                           | 7 days (today)                             | Until deleted                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Storage limitation (art. 5(1)(e))                       | Short by default; easy to justify          | Defensible when the purpose is "your own history, which you asked us to keep", the period is stated, and deleting is easy. A history nobody opened for years is harder to justify: a long cap for inactivity (for instance 24 months) answers that                                                                              |
| Transparency (art. 13)                                  | The beta guide says 7 days                 | The privacy statement and the in-app text must state the new period **before** it applies                                                                                                                                                                                                                                       |
| Existing users                                          | No change                                  | A change of retention for data already collected: tell them (a note in the app is enough for an extension that only applies to conversations from then on)                                                                                                                                                                      |
| Erasure (art. 17), access and portability (art. 15, 20) | Account deletion cascades                  | The same cascade; plus delete one, delete all (built). **Export does not include conversations today**: with a permanent history, add them to the data export (not in this sprint; noted as follow-up)                                                                                                                          |
| Data minimisation                                       | 100 messages                               | 200 messages per conversation, 1,000 conversations per person per household (technical guards)                                                                                                                                                                                                                                  |
| Special categories                                      | Free text can contain them                 | The same text, kept longer: a larger exposure if an account is taken over. No new processing                                                                                                                                                                                                                                    |
| Backups                                                 | Rows leave the daily backups within 7 days | A deleted conversation stays in the daily backups for their 7 days (unchanged), then is gone                                                                                                                                                                                                                                    |
| Other household members                                 | Never see it                               | Never see it (only the server reads it, as the person of the verified session; tested)                                                                                                                                                                                                                                          |
| Leaving a household                                     | Deleted at once (since 0084)               | The same: the person's conversations of that household (the history and the one of before) and their reservations are deleted in the same transaction that ends the membership (left, removed, household or account deleted). Rejoining later gives nothing back. A question being answered meanwhile is neither given nor kept |
| AI provider                                             | Last 10 turns of the one conversation      | Last 10 turns of the **open** conversation only; an old conversation is sent again only if the person continues it                                                                                                                                                                                                              |

Storage and cost per retention choice are measured in `PERFORMANCE-AND-COST.md` (pull request E).

## 3. What the code does until the decision

- `private.sommelier_retention` holds one row, `default`, with `inactive_days = 7`. A history conversation that was
  not used for 7 days is hidden at once and deleted by the hourly job, exactly like today's conversation. So
  switching the history on changes nobody's retention.
- `inactive_days = null` means "until the person deletes it". Any whole number of days from 1 is allowed.
- The value is read by the database for every person (`private.sommelier_retention_days(user)`). A difference
  between plans is one later migration: add a tier row and let that function choose it. Nothing is built or switched
  on for plans now.
- The screen shows the period the database reports (`retentionDays`), so its text is never ahead of or behind the
  setting.
- "Use" is a question asked. Opening, renaming or pinning a conversation does not extend it. Pinned conversations
  expire like others.

## 4. Decisions asked

**D1 · retention of history conversations.** Options:

| Option                                            | Product                                       | Privacy                                                                                               |
| ------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A. Until deleted (`null`)                         | The owner's preference; a permanent assistant | Needs the statement updated first; export should follow; no automatic clean-up of abandoned histories |
| B. A long cap, for instance 24 months without use | In practice permanent for anyone who uses it  | **Recommended.** Same statement update, but abandoned data is cleaned up by itself                    |
| C. Stay at 7 days                                 | A history that empties itself; little value   | No change needed                                                                                      |

**D2 · what a deleted conversation leaves behind.** Today (0046) a rating outlives its conversation: it holds no
words, only ids, thumbs up or down, the model and the kind of question, and it is deleted with the account. The
history keeps that rule. The alternative is to delete a conversation's ratings with it; the quality figures then
lose every rating of a deleted conversation. Recommended: keep the rule, and say so in the privacy statement
("anonymous usage figures" would be wrong: the rows carry the person's id until the account is deleted).

Related, not blocking: whether pinned conversations should be exempt from expiry (today: no), and adding
conversations to the data export.
