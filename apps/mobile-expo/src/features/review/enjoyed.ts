import type { ReviewPrompt } from "./prompt";

/**
 * THE BOTTLES JUST OPENED on a wine's page, until it is sure that they stay open. A message with Undo tells of them; only
 * when that message has gone, and none of its bottles was put back, was it a good moment: then it is counted, and the
 * app may ask for a rating (rules.ts). A page that is left before that counts nothing.
 */
export class Enjoyed<Message extends object> {
  private readonly waiting = new Map<Message, readonly string[]>();

  constructor(private readonly review: Pick<ReviewPrompt, "good" | "rest">) {}

  /** These bottles were opened, and `message` says so, with Undo. */
  opened(message: Message, bottleIds: readonly string[]): void {
    this.waiting.set(message, bottleIds);
  }

  /** One of these is put back, or was tried to be: what it was opened with does not count. */
  undone(bottleIds: readonly string[]): void {
    for (const [message, opened] of this.waiting)
      if (opened.some((id) => bottleIds.includes(id))) this.waiting.delete(message);
  }

  /**
   * `message` has left the screen: its Undo is over. Decided a moment later, since a tap on Undo sends the message away
   * first and puts the bottle back right after (ui/said.ts, `act`).
   */
  gone(message: Message, still: () => boolean): void {
    if (!this.waiting.has(message)) return;
    queueMicrotask(() => {
      if (!this.waiting.delete(message)) return;
      this.review.good();
      void this.review.rest(still);
    });
  }
}
