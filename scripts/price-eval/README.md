# Price eval: how often does the look-up find a price?

A one-off measurement of the price look-up (`wine_valuation`) on the 30 well-known wines in `wines.ts`. No user's data:
the wines were chosen for the test. **The paid step is the owner's decision, each time.** Without its flags the script
sends nothing.

1. `pnpm price:eval`: the wines, and the most it can cost. Sends nothing.
2. `pnpm price:eval ask --phase old --owner-approved --max-usd 2 --key-file <file>`: the prompt from before the change,
   once per wine.
3. `pnpm price:eval replay`: those answers through the old and the new check. Free, as often as you like.
4. `pnpm price:eval ask --phase new …` (same flags): the new prompt, on the 15 wines the first round had most trouble with.
5. `pnpm price:eval replay` again. Read the pages it lists: whether a page is really about that wine is for a person to see.
   Prices looked up by hand go in `eval/price/reference.json` (`{ "<wine id>": 12.5 }`, euro per bottle).

**It passes** when the person sees a price for at least 75% of all 30 wines, no page is about another wine, and 80% of the
prices are within 25% of the ones looked up by hand. "Sees" is per version: #352 alone shows a price for the vintage itself
and nothing else; with #353 also other vintages, labelled. A call that timed out or was cut off shows nothing. The section
PASS MARK counts this over all 30 wines: the new prompt's answer where it was asked (the 15 hardest wines), and for the
others the old prompt's answer through the new check, which stands in for an answer that was not paid for.

**What it took** compares both prompts on the same wines: the web calls, cost and time that were really used. It asks the
app's own question with the app's own limits (`valuationRequest`); the old prompt has the limits it had. Each answer is kept
with what the provider's raw answer said (`trace.ts`): the status and address of every web call, which pages the search
reported, and how much text came back per page. That shows what a page that would not open looks like, which the provider's
documentation does not say. For it the test also asks for the results of each web call, which the app does not.

**The money.** $2.00 for all runs together, in `ledger.ts`: no option raises it. Before each call the most it is expected to
cost is written to the ledger; if that does not fit, the call is not sent. A call that fails or never comes back counts
in full. It also stops after three failures in a row, and when a call cost more than was held for it. The amounts are the
app's own estimates (`server/ai/pricing.ts`, which errs high), not the provider's bill.

**The key.** Only from the file named with `--key-file`; a key in the shell is ignored, and no key is ever printed. Use the
key of the provider's staging project, which has its own hard limit, never production's
(`docs/review-environment/PREVIEW-ISOLATION.md`). The script cannot tell the two apart: that is for whoever makes the file.
Delete the file afterwards. The script talks to the AI provider only: no database, no Vercel, no server of CELLR's.

Answers, the ledger and the report stay on your machine in `eval/price/` (ignored by Git).
