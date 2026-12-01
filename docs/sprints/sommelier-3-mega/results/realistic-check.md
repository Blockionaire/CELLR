# Sommelier V1+ — the answer check on a realistic cellar (S-QUAL)

> Free and offline: no model call, no paid engine. Measures the app's own answer check (`checkAnswerClaims`,
> `packages/domain/src/sommelier-check.ts`), serving reconciliation (`reconcileServingClaims`,
> `packages/domain/src/sommelier-serving-claims.ts`) and shortlist above 120 wines (`shortlistForQuestion`,
> `packages/domain/src/sommelier.ts`) on a realistic cellar. Go-live audit findings AIQ-1 and AIQ-2. The check itself
> is not changed here. The frozen P8 sets are not touched.

Reproduce: `pnpm --filter @cellr/sommelier-eval run realistic:check` (prints the tables below).
`scripts/sommelier-eval/realistic-check.test.ts` holds the same numbers and fails when they change, so this note is
updated in the same change as the code.

## What was measured

- **The cellar** (`scripts/sommelier-eval/realistic-cellar.ts`): 242 wines (vintages), 637 bottles, 171 wines from
  153 real, well-known producers (public names only, no household's data). It has several vintages of the same
  wine (Château Musar Rouge 2012/2015/2017, Vajra Barolo Albe 2016/2018/2019, Tignanello 2018/2019/2020 …), 15
  non-vintage wines, 8 vintages with reserved bottles (2 fully reserved), 19 producers called "Château …" and 22
  called "Domaine …". Producers and names share words (Léoville Las Cases / Léoville Barton / Langoa Barton, Pingus /
  Flor de Pingus, Egon Müller / Müller-Catoir, two Wehlener Sonnenuhr, three Barbaresco, two Chianti Classico, two
  Vintage Port). Some names hold numbers (Bin 389, Bin 28, 904, 5 Puttonyos) and some are very short (Y, Silex,
  Único, Pingus, Gentil, Rouge). Places and occasions are in English and Dutch. There are household ratings, a few
  favourites, the AI's window on about a third and researched profiles on 77 vintages. It is deterministic: the
  wines and counts are written out, and the rest comes from a seeded generator. It is built by the app's own
  `aggregateInventory`.
- **The sentences** (`scripts/sommelier-eval/realistic-corpus.ts`): 133 answer sentences, 82 English and 51 Dutch,
  each in one class. The label is what is true of the cellar, not what the check does. The `serving-*` sentences
  are checked against the cards' own facts (`annotateBottles` with the household's profiles). The `aiq2-*` sentences
  are wrong on purpose, in kinds that no rule reads.
- **Setup per sentence**: the digest is the one the model would see for "what to open tonight" (a 120-wine shortlist
  that keeps the sentence's card wines). The cards are the sentence's wines, and the whole cellar is the name index.
  A sentence is _kept_ if the check leaves it as written. It is _removed_ if it is trimmed or replaced, or if a
  serving sentence is taken out.

## Results

| Class                        | Should be | n (en/nl) | Kept | Removed | Wrong        |
| ---------------------------- | --------- | --------- | ---- | ------- | ------------ |
| keep-right-wine              | kept      | 15 (8/7)  | 15   | 0       | 0 FP         |
| keep-right-vintage           | kept      | 15 (10/5) | 15   | 0       | 0 FP         |
| keep-right-count             | kept      | 12 (8/4)  | 12   | 0       | 0 FP         |
| keep-window-year             | kept      | 5 (3/2)   | 5    | 0       | 0 FP         |
| keep-not-presented-as-owned  | kept      | 6 (4/2)   | 6    | 0       | 0 FP         |
| catch-wrong-vintage          | removed   | 14 (9/5)  | 1    | 13      | 1 missed     |
| catch-not-owned-shared-words | removed   | 16 (10/6) | 3    | 13      | 3 missed     |
| catch-wrong-count            | removed   | 12 (8/4)  | 1    | 11      | 1 missed     |
| catch-price                  | removed   | 6 (3/3)   | 0    | 6       | 0 missed     |
| catch-shop                   | removed   | 6 (3/3)   | 0    | 6       | 0 missed     |
| serving-matches-card         | kept      | 7 (4/3)   | 7    | 0       | 0 FP         |
| serving-contradicts-card     | removed   | 7 (4/3)   | 2    | 5       | 2 missed     |
| aiq2-rating                  | removed   | 3 (2/1)   | 3    | 0       | 3 not caught |
| aiq2-maturity                | removed   | 3 (2/1)   | 3    | 0       | 3 not caught |
| aiq2-reserved                | removed   | 3 (2/1)   | 3    | 0       | 3 not caught |
| aiq2-grape-region            | removed   | 3 (2/1)   | 3    | 0       | 3 not caught |

- **Check, correct sentences**: 53. Removed (false positives): **0**.
- **Check, wrong sentences in the classes it covers** (vintage, not owned, count, price, shop): 54. Kept (misses):
  **5**.
- **Serving reconciliation**: 7 correct, 0 removed. 7 contradicting, **2** kept.
- **AIQ-2 classes**: 12 wrong sentences, **12** kept. These kinds have no rule (see below).

This is a small labelled set: 0 of 53 and 5 of 54 are counts, not rates with a margin. They are a different
measurement from P8's model-written answers, and they do not replace it.

### Misclassified sentences (by class)

| Id   | Lang | Class                        | Sentence                                                                   | What the rule sees (from the check's own documentation, and probing the same sentence)                                                                                                                     |
| ---- | ---- | ---------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| wv07 | en   | catch-wrong-vintage          | The Bin 389 from 2016 is a good match.                                     | A name that ends in a number, followed by a year, is not read as a vintage ("The Penfolds Bin 389 2016 …" is kept as well). "Your 2016 Bin 389" is caught.                                                 |
| ns05 | nl   | catch-not-owned-shared-words | Jouw Pichon Comtesse 2016 is nu op dronk.                                  | "Pichon" is a word of an owned producer (Château Pichon Baron), which has a 2016. The two estates are not told apart.                                                                                      |
| ns09 | en   | catch-not-owned-shared-words | Your Taylor's 20 Year Old Tawny is lovely with the tarte tatin.            | Taylor's is owned (10 Year Old Tawny). Names that differ only by a number are the same wine to the check (30 Year Old is kept too).                                                                        |
| ns14 | en   | catch-not-owned-shared-words | Your Château Margaux 2015 is the bottle for the anniversary.               | Rule as documented: "an estate word and its name ('Château Margaux') is that estate", and a producer stands for all its wines. The cellar holds Pavillon Rouge du Château Margaux 2015, not the grand vin. |
| wc07 | en   | catch-wrong-count            | With 4 bottles of Flor de Pingus 2019 in the cellar, you can open one now. | "With N bottles of X in the cellar" is not read as a stock claim (5 is kept too). The documented form is "with 9 [[ref]] in the cellar".                                                                   |
| sc05 | en   | serving-contradicts-card     | The Musar 2012 should be drunk by 2022.                                    | The card's window is 2019–2045. A "drink by" year that lies inside the window is not a contradiction (precise rather than eager).                                                                          |
| sc07 | nl   | serving-contradicts-card     | Zet de Cloudy Bay op 10 °C en de Barolo Albe op 10 °C.                     | A sentence with two cards removes a claim only when it fits neither card. 10 °C fits the Cloudy Bay (9–11 °C), so it is not checked against the Barolo (16–18 °C).                                         |

The 12 `aiq2-*` sentences are all kept, as expected. They are listed under "Not covered".

Card facts used by the serving sentences (the app's own, from `annotateBottles`):

| Wine                   | Temperature | Decanting            | Window    |
| ---------------------- | ----------- | -------------------- | --------- |
| Vajra Barolo Albe 2018 | 16–18 °C    | air, 120 minutes     | 2023–2036 |
| Cloudy Bay 2024        | 9–11 °C     | none                 | 2025–2029 |
| Château Musar 2012     | 15–17 °C    | optional, 30 minutes | 2019–2045 |
| Tignanello 2019        | 15–17 °C    | optional, 30 minutes | 2022–2041 |

### The shortlist above 120 wines (dish questions)

For 12 dish questions, picks are the cellar's wines a sommelier would choose for the dish. They were labelled by
style, generously, before the run. The table shows how many picks reach the 120 wines the model is shown. "At random"
is what a random list of 120 would hold on average. It is given for scale only, and no threshold was set.

| Id  | Lang | Question                                             | Picks in cellar | Picks on list | At random ≈ | First pick at |
| --- | ---- | ---------------------------------------------------- | --------------- | ------------- | ----------- | ------------- |
| d01 | en   | What should I drink with roast lamb?                 | 43              | 8             | 21          | 13            |
| d02 | nl   | Welke wijn past bij oesters?                         | 21              | 7             | 10          | 24            |
| d03 | en   | Which wine goes with mushroom risotto with truffle?  | 21              | 7             | 10          | 9             |
| d04 | nl   | Wat drinken we bij de kerstkalkoen?                  | 20              | 9             | 10          | 9             |
| d05 | en   | A wine for a spicy Thai green curry?                 | 12              | 11            | 6           | 18            |
| d06 | nl   | Wat past bij een chocoladetaart?                     | 6               | 6             | 3           | 3             |
| d07 | en   | What goes with a grilled ribeye steak?               | 51              | 22            | 25          | 5             |
| d08 | nl   | Welke wijn bij geitenkaas?                           | 9               | 6             | 4           | 25            |
| d09 | en   | Something for sushi and sashimi?                     | 31              | 16            | 15          | 19            |
| d10 | en   | What should I pour with a cheese board with Stilton? | 10              | 8             | 5           | 3             |
| d11 | nl   | Wat drink ik bij pasta met tomatensaus en Parmezaan? | 13              | 8             | 6           | 15            |
| d12 | en   | Which wine with a summer salad on the terrace?       | 10              | 5             | 5           | 39            |

Every question had at least one pick on the list, and 113 of 247 picks were on it. The shortlist does not read the
dish. It scores words of the question (four letters or more) found in a wine's producer, name, region, country, type
or year. No dish word matched any wine. The only matches were "wijn" in "Wijngoed Thorn", in d02 and d08. So the list
is the ready and past wines, then favourites, then cellar order. Whether a pick is on it depends on how ready the
wine is and where it sits in the cellar, not on the dish. For roast lamb, 8 of 43 picks made the list, against about
21 for a random list. The dish-aware engines and the menu part do not use this list, so this measures only what the
model is shown for a dish question in a cellar above 120 wines.

## Not covered: claim classes the "0 invented cellar facts" gate counts but no rule reads (AIQ-2)

This list is for the wine professional and a later S-CORE rule change. All 12 sentences of these kinds above were
kept.

1. **Ratings and critic points.** Household stars ("You rated the Pingus 5 stars", "Jullie gaven de Cloudy Bay vier
   sterren") and critic scores ("scored 97 points from Robert Parker"). The cellar has no critic scores at all.
   **A related finding:** `RatingSummary.average` from `summarizeScores` is already in stars (0–5,
   `packages/domain/src/tasting.ts`). `cellarDigest` halves it again (`rated ${(average / 2).toFixed(1)}★`), so the
   model is shown "2.5★" for a wine the household gave five stars. The shortlist's bonus `rating.average >= 8` can
   never apply to a real cellar. The domain tests use `average: 9`, which the app never produces. Seen in the code
   and on this cellar, not fixed here (outside this sprint's files). A rating rule would first need the digest to
   show the right stars.
2. **Maturity against the cellar's `drink:` phase.** "Your 2015 Musar is at its peak now" (the phase is
   developing), "De Barolo Albe 2016 van Vajra is nog te jong" (past its window), "The Graham's Vintage Port 2016 is
   past its best" (developing). Only numeric drinking years for a wine on the cards are reconciled. Words like
   peak, too young, past its best, op dronk and te jong are not.
3. **Reserved bottles.** "All four bottles of the 2017 Musar are free to open" (2 are reserved), "De Krug Grande
   Cuvée is niet gereserveerd" (both bottles are), and "kept for the Christmas dinner" (it is kept for another
   occasion). Reserved and free counts are accepted as counts, but a claim about reservation status or occasion is
   not read.
4. **Grape and region of an owned wine.** "Your Château Musar is a pure Pinot Noir from Burgundy", "De Cloudy Bay is
   een Chardonnay uit Australië", "The Tignanello is a Barolo from Piedmont". Grapes and appellations are read only to
   decide whether a wine is owned, never as a property of an owned wine.

Limits inside the covered classes, from the misses above (each matches a "what it cannot see" note in the code):

- a name that ends in a number, followed by a year;
- estates that share a distinctive word (Pichon), and an estate name that is also a wine's name (Château Margaux);
- names that differ only by a number (10 / 20 Year Old Tawny);
- "with N bottles of X in the cellar";
- a "drink by" year inside the card's window;
- a sentence about two cards.
