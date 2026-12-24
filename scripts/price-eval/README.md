# Price eval: how often does the look-up find a price?

A measurement of the price look-up (`wine_valuation`) on the 30 well-known wines in `wines.ts`. No user's data: the wines
were chosen for the test. **The paid step is the owner's decision, each time.** Without its flags the script sends nothing.

## The result of 24 December 2026

A new prompt (`wine_valuation@v4`: shops in the person's market first, stop after three shops) was measured against the one
that was live (`v2`). 60 calls, $1.71 by the app's own estimate. **The new prompt did not pass, and is not in the app.**

|                                                      | New prompt, new check | Old prompt, old check | Old prompt, new check |
| ---------------------------------------------------- | --------------------- | --------------------- | --------------------- |
| A price for the vintage itself (needs 75%)           | 27 of 30              | 30 of 30              | 30 of 30              |
| Within 25% of the reference price (needs 80%)        | 11 of 16              | 12 of 16              | 12 of 16              |
| Pages now about another wine or vintage (needs none) | 4 of 55               | 1 of 86               | 1 of 86               |

- Nothing shows that the new prompt is better. 11 against 12 of 16 is no real difference, and the old prompt would not have
  passed either.
- **The app keeps the old prompt, asked exactly as before, with the new check.** The check changes how reliable the answer
  is, not how good the prices are: a failed search is no longer "no price found".
- About 7 of the old prompt's 86 prices were without VAT: it does not ask for that, so the check cannot see it.
- The old prompt named no other vintage in any of its 90 sources: it is told to call such a page another wine.
- The pages were opened the same day with plain requests. 23 of the 151 could not be opened. A page that is wrong now may
  have been right in the search provider's copy.
- The new prompt was removed from the code (it is in the history of #352). Its saved answers can still be replayed.
- What was seen on these 30 wines (another market, the middle price, VAT) is a hypothesis: a next prompt is measured on
  other wines, with the pass mark set beforehand.

## How to use it

1. `pnpm price:eval`: the wines, and the most a round can cost. Sends nothing.
2. `pnpm price:eval replay`: the saved answers through the checks, with the verdict and the report. Free, as often as you
   like. Open the pages it lists: is each about that wine, and about the vintage it was counted for? Look on the page
   itself, not at its address: many shops send an old vintage's address to the newest one. Another wine or another vintage
   is a wrong page; those go in `eval/price/wrong-pages.json`, a list of addresses, or `[]` when there are none. Then
   `replay` again.
3. `pnpm price:eval ask --phase old --owner-approved --max-usd 1.9 --key-file <file>`: the app's own question. PAID.
   `--phase new` is refused: there is no new prompt now. The next one goes in `requestFor` (`versions.ts`), and needs new
   wines (`wines.ts`), new reference prices and the owner's approval of an amount (`ledger.ts`). The new prompt goes first,
   on every wine; the app's own only to compare with, on as many wines as the rest of the money pays for.

Both rounds go through the wines in one fixed order, one of each kind in turn (`IN_ORDER`), so what the money leaves room
for is a mix that nobody picked. **There is no second draw**: a wine that was answered, timed out or was cut off is not
asked again. Only one that got no result at all (a refused key, a busy provider, no connection) can be, by running the same
command again.

**It passes** when, over ALL 30 wines and with the new prompt, the person sees a price for at least 75%, no page is about
another wine or vintage, and 80% of the prices are within 25% of the reference prices. A wine whose call failed, or that was
never asked, counts as nothing found. The report prints PASS or FAIL per version: #352 alone shows a price for the vintage
itself and nothing else; with #353 also other vintages, labelled. With fewer than ten prices to compare with, how right they
are is "not enough to judge", and the verdict says so. The numbers are in `report.ts` (`PASS_MARK`).

**The reference prices** were read on 2026-12-24, before there was any answer, by an AI agent with web search and page
fetches: not by a person in a browser, and not by the service this test measures. For each it opened a shop's own page and
read the price of one 75 cl bottle of that wine and vintage, in euro, on sale at a shop in the euro area; of several shops
the middle one (of two in the middle, the lower). Not every page says in so many words that tax is included or how large the
bottle is. 18 of the 30 wines had such a price. Two were left out beforehand, because the only shop that had the wine asked far more than
the ones that had sold out: Valbuena 5º 2018 and Tignanello 2019. The other 16 are the reference, and after the first
answer it does not change. The report prints the file's SHA-256, which must be
`31bc0aef0760f53d1ef0eded0c1cc526062b3fa30b3f92caf90b901b4a5e9cc8`.
Each has its page and the day it was read; one without them is refused:
`{ "<wine id>": { "eur": 12.5, "page": "https://…", "seen": "2026-12-24" } }`. Step 1 prints the ids.

**What it took** compares both prompts on the same wines: the web calls, cost and time that were really used. It asks the
app's own question with the app's own limits (`valuationRequest`). Each answer is kept
with what the provider's raw answer said (`trace.ts`): the status and address of every web call, which pages the search
reported, and how much text came back per page. That shows what a page that would not open looks like, which the provider's
documentation does not say. For it the test also asks for the results of each web call, which the app does not.

**The money.** $2.00 for all runs together, in `ledger.ts`: no option raises it. Before each call the most it is expected to
cost is written to the ledger; if that does not fit, the call is not sent. A call that fails or never comes back counts
in full. It also stops when the very first call of a run fails (a refused key or request: it prints the HTTP status), after
three failures in a row, and when a call cost more than was held for it. The amounts are the app's own estimates
(`server/ai/pricing.ts`, which errs high), not the provider's bill; so the commands say 1.9 and leave a little under the $2.

Only one paid run goes at a time: `eval/price/running.lock` holds the place. A run that was killed leaves it there; rename it
only when no other is running.

**The key.** Only from the file named with `--key-file`, which lies OUTSIDE this repository, for example in your own user
folder: the repository is public, and a file in it is one `git add` away from being published (one inside it is refused).
A key in the shell is ignored, and no key is ever printed. The key goes to the provider's own address only, with the app's
default model: `AI_` settings in the shell that say otherwise are refused. Use the key of the provider's staging project, which has its own
hard limit, never production's (`docs/review-environment/PREVIEW-ISOLATION.md`). The script cannot tell the two apart: that
is for whoever makes the file. Give its full path, and delete the file afterwards. The script talks to the AI provider only: no database, no Vercel, no server of CELLR's.

Answers, the ledger and the report stay on your machine in `eval/price/` (ignored by Git).
