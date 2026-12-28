import type { KeyPhoto } from "./compare-score";
import type { ClaudeClient, Lines, Reader } from "./readers";

/**
 * MADE-UP ANSWERS for a dry run of the comparison: everything runs as it will (the photo, the request, the check of the
 * answer, the money, the counting) and nothing leaves the machine. The answers come from the key, with a few planted
 * mistakes so that every kind of outcome shows up in the report. They say nothing about any model.
 */
export function madeUpAnswer(prompt: Reader["prompt"], key: KeyPhoto, turn: number): unknown {
  const text = (field: keyof KeyPhoto) => {
    const { value } = key[field].printed;
    return value === null || Array.isArray(value) ? null : String(value);
  };
  const { value: grapes } = key.grapes.printed;
  // planted: now and then another country, and an appellation left out
  const country = turn % 5 === 0 ? "NZ" : text("country");
  const appellation = turn % 4 === 0 ? null : text("appellation");
  const code = country && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : null;
  const sure = { producer: "high", wine_name: "high", vintage: "high" };
  if (prompt === "v2")
    return {
      is_wine_label: true,
      producer: text("producer"),
      wine_name: text("name"),
      vintage: text("vintage") === null ? null : Number(text("vintage")),
      non_vintage: false,
      wine_type: "red",
      country_code: code,
      region: text("region"),
      appellation,
      grapes: Array.isArray(grapes) ? grapes : [],
      abv_percent: null,
      volume_ml: null,
      text_seen: "",
      label_corners: null,
      confidence: sure,
    };
  const lines = [text("producer"), text("name"), text("vintage"), text("region"), appellation];
  return {
    is_wine_label: true,
    text_lines: [...lines, ...(Array.isArray(grapes) ? grapes : [])].filter((l) => l !== null),
    producer: text("producer") ?? "",
    wine_name: text("name") ?? "",
    vintage: text("vintage") ?? "",
    non_vintage: false,
    wine_type_words: "bottle",
    wine_type: "red",
    // not in the copied lines: our own check takes it out again
    country_words: code ? "Product of somewhere" : "",
    country_code: code ?? "",
    region: text("region") ?? "",
    appellation: appellation ?? "",
    grapes: Array.isArray(grapes) ? grapes : [],
    abv_percent: 0,
    volume_ml: 0,
    label_corners: [],
    confidence: sure,
  };
}

let turn = 0;

/** Lines that lead nowhere: both answer by themselves, in the providers' own shapes. */
export function dryLines(reader: Reader, key: KeyPhoto): Lines {
  const answer = JSON.stringify(madeUpAnswer(reader.prompt, key, ++turn));
  return {
    openAiKey: "dry-run",
    fetcher: async () =>
      Response.json({
        model: reader.model,
        choices: [{ message: { content: answer } }],
        usage: { prompt_tokens: 3000, completion_tokens: 200 },
      }),
    claude: {
      messages: {
        create: async () => ({
          stop_reason: "end_turn",
          content: [{ type: "text", text: answer }],
          usage: { input_tokens: 3000, output_tokens: 200 },
        }),
      },
    } as unknown as ClaudeClient,
  };
}
