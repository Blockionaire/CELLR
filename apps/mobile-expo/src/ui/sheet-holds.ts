/**
 * Who holds a sheet still, apart from React Native so it runs under Node. Each thing in the sheet that keeps a finger
 * for itself (the stars' slide, the chart's drag, the chart's lift) holds and lets go under its own name, so one
 * letting go never frees the sheet while another still holds it; the sheet is held while anyone is.
 */
export class SheetHolds {
  private readonly by = new Set<string>();

  /** `who` holds (`held` true) or lets go; says whether the sheet is still held by anyone. */
  set(who: string, held: boolean): boolean {
    if (held) this.by.add(who);
    else this.by.delete(who);
    return this.by.size > 0;
  }
}
