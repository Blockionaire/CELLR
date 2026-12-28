# Scan eval

A way to measure how well the app reads wine labels, using your own photos. It answers "is the scan good
enough, and did my last change make it better or worse?" with numbers instead of a feeling. It is the
regression set from decision D9 in the architecture plan.

## What it measures

For each photo it runs the **same label reading the app runs** (same instructions to the model, same strict
answer format, same sanity checks such as "a vintage of 2087 is dropped") and compares the result to what you
wrote down. You get:

- accuracy per field: producer, wine name, vintage, type, country, region, grapes;
- the share of photos where the right wine was identified (producer, wine and vintage all correct);
- average and slowest-5% time per photo, and tokens used;
- a list of every miss: photo, field, what you expected, what it read.

Names are compared forgivingly (case, accents, "Château"/"Domaine" and punctuation do not matter; enough
shared words counts). Vintage, type and country must be exactly right.

## Cost

One vision call per photo, the same call a scan makes in the app: roughly a cent or two each. A run over 50
photos costs about a euro at most. Nothing else is called, and nothing is saved anywhere but your own disk.

## How to use it

1. Put your label photos in `eval/scan/photos/` (jpg, png or webp; 30-50 bottles is a good set, a mix of easy
   and awkward labels).
2. Copy `eval/scan/expected.example.json` to `eval/scan/expected.json` and write what each photo really says.
   The format and every field are explained in `eval/scan/README.md`.
3. Run it, with the key set for that one command:

   ```
   OPENAI_API_KEY=sk-... pnpm scan:eval
   ```

   Try `pnpm scan:eval --limit 5` first to see it work on a handful.

4. Read the table, then open `eval/scan/report.json` for detail. The thresholds in the architecture plan
   (when a scan counts as strong or ambiguous) are meant to be tuned against these numbers.

Without photos, or without a key, the command says so and exits cleanly (exit code 0), so it can never break
the build.

## Privacy

- The photos, `expected.json` and `report.json` are in `.gitignore`. **Never commit them** and never put real
  photos or an API key anywhere in the repository (it is public).
- Photos stay on your machine and are sent only to OpenAI, to be read, exactly as a scan in the app does.
- The key is read from the environment and is not written anywhere.

## How it works (for the curious)

`scripts/scan-eval/run.ts` builds the app's own scan service (`server/scans/service.ts`) with the real AI
provider and plain stand-ins for storage, the scan budget and the cellar. Photos are first shrunk and
re-encoded like the phone does (longest side 1600 px, JPEG 85%). Scoring lives in `scripts/scan-eval/score.ts`
and `report.ts`, with unit tests (`pnpm --filter @cellr/scan-eval test`, also part of `pnpm test`).

## Two readers side by side (`pnpm scan:compare`)

`scan:eval` says how good today's reader is. `scan:compare` answers another question: would a different prompt, or
another model, read better? It asks each reader the same photos and judges every answer against one answer key.

| Column     | Reader                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------- |
| A          | Today: the app's prompt and model                                                         |
| B-, B, C   | The candidate prompt (`label-v3.ts`) with the same model                                  |
| D          | The app's prompt with Claude Haiku 5.5                                                    |
| E-, E, F   | The candidate prompt with Claude Haiku 5.5                                                |
| G          | The candidate prompt with today's model thinking a little                                 |
| with a `+` | The same answers with the app's place rules and grape names; C and F are that for B and E |
| with a `-` | The bare answer, without the check that a value stands in the words the model copied      |

One paid answer fills several columns, so it shows what each step brings and costs nothing extra.

### What is counted

A value is **right** (printed on the label), **added** (true, but not printed), **missed** (printed, nothing given),
**empty** (nothing printed, nothing given), **wrong** (neither printed nor true) or **unjudged** (the key itself is not
sure). Wrong and empty are never added up: an empty field costs a few taps, a wrong one ends up in somebody's cellar.

The rule for "better" was fixed before the first measurement: fewer wrong values than today, no more wrong countries,
and per field at most one printed value lost. One or two fewer wrong values on this few photos can be chance, and the
report says so.

### The answer key

One JSON file next to the photos: `{ "photos": [{ "photo": 1, "fields": { … } }] }`, with for each of `producer`,
`name`, `vintage`, `type`, `country`, `region`, `appellation` and `grapes`:

```json
{
  "printed": { "value": null, "sure": true },
  "true": { "value": "Bourgogne", "sure": true, "accept": ["Burgundy"] }
}
```

`"unjudged": ["…"]` under `true` names an answer that was agreed beforehand to be neither right nor wrong, for every
reader. The number is the last number in the photo's file name. Write the key before you run anything, and have a second person
(or model) write one too without seeing the first.

### Running it

```
pnpm scan:compare pilot --dir <folder> --pilot 1,2,3 --limit-usd 1 --openai-key-file <file> --claude-key-file <file>
```

1. `pilot`: a few photos. The candidate prompt may still change; a changed prompt is asked again.
2. `rest`: the other photos. From here the candidate is fixed: the script refuses a changed one, because a prompt
   adjusted to the photos it is judged on proves nothing. The report keeps the two groups apart, and says when the answer
   key or the scoring changed after this moment.
3. `effort`: column G. 4. `repeat`: everything once more (at most twice), to see how much is chance.
4. `report`: only counts again; asks nothing.

Add `--dry-run` to any step to go through all of it with made-up answers: no key, no network, no cost, in a folder of
its own.

### Money, keys and privacy

- `--limit-usd` is one limit for all runs together, kept with the first request: another amount later is refused. Before each request the most it can cost is set aside, and nothing
  goes out that could pass the limit. A request whose cost never came back keeps its whole amount. No request is
  retried by itself; `--again` asks the ones without an answer once more.
- Keys are read from the two files only: not from the environment, not from the command line, and never written. Keep
  those files outside the repository, and delete them after the last run.
- The photos go to OpenAI and to Anthropic, and nowhere else. The key, the answers and the full report stay in the
  folder you name (`compare/` in it). The terminal shows counts only, no value from a label.
- Claude is used here only. The app has no Claude provider.
