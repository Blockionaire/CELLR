/**
 * One person's own share of the AI: an amount per UTC day and per UTC month, inside the total for everybody
 * (server/privileged/ai-budget.ts, migration 0092). Which of the two is used up says when the AI works again for them.
 */
export type AiSharePeriod = "day" | "month";

/**
 * What the server says when a person's share is used up. Both clients show it in the person's language
 * (known-messages.ts). "For this": it is said by everything but reading a label, which may use a little more of the share
 * (server/privileged/ai-budget.ts), so the scanner may still work. "Tomorrow morning": the UTC day ends an hour or two after midnight in most of Europe.
 */
export const AI_SHARE_USED: Record<AiSharePeriod, string> = {
  day: "You've reached today's AI limit for this. It works again tomorrow morning.",
  month: "You've reached this month's AI limit for this. It works again on the 1st of next month.",
};

/** The value for the `{share, select, …}` in the messages: whose limit it was, and with that when it is over. */
export const shareWord = (share: AiSharePeriod | null | undefined): AiSharePeriod | "none" =>
  share ?? "none";
