import type { AbstractIntlMessages } from "next-intl";

type Messages = AbstractIntlMessages;

/** `above` with `extra` added: what a layer hands on to the client components inside it. Writes to neither. */
export function mergeMessages(above: Messages, extra: Messages): Messages {
  const out: Messages = { ...above };
  for (const [key, value] of Object.entries(extra)) {
    const had = out[key];
    out[key] =
      typeof had === "object" && typeof value === "object" ? mergeMessages(had, value) : value;
  }
  return out;
}
