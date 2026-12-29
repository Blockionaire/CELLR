/**
 * "DO YOU ALREADY HAVE A LIST?" (steps.ts, `list`), answered with yes: the import opens once the person has a household
 * (bring-list.tsx), because there is nothing to bring a cellar over to before that.
 *
 * Kept in memory only, with whose answer it was, and taken once. An app that was closed in between has forgotten it:
 * the import is under Profile and in an empty cellar too. Every wipe clears it (wipe.ts).
 */
export class ListWish {
  private of: string | null = null;

  want(userId: string): void {
    this.of = userId;
  }

  /** Whether this person asked for it: true once. Another person's answer is dropped. */
  take(userId: string): boolean {
    const mine = this.of === userId;
    this.of = null;
    return mine;
  }

  clear(): void {
    this.of = null;
  }
}

export const listWish = new ListWish();
