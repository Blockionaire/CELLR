/**
 * THE OFFLINE LINE IS SAID ONCE. The line can be on screen more than once for VoiceOver: a page over the tabs has one,
 * and the tab bar under it keeps its own (ui/offline-banner.tsx). And its words change in the first moments: the iPhone
 * says it is offline, then the saved copy comes with its time. So the lines tell this, and it speaks: once, a moment after
 * the first words, with the words of the page in front. It speaks again only after every line has gone.
 */
export const VOICE_AFTER_MS = 500;

export interface LineVoice {
  /** A line that is on a page now; the later one is in front. */
  join(): object;
  /** Its words; null when it says nothing, or left. */
  words(line: object, words: string | null): void;
}

export function createLineVoice(say: (words: string) => void): LineVoice {
  let count = 0;
  const order = new WeakMap<object, number>();
  const standing = new Map<object, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let said = false;
  return {
    join() {
      const line = {};
      order.set(line, (count += 1));
      return line;
    },
    words(line, words) {
      if (words === null) standing.delete(line);
      else standing.set(line, words);
      // A line that gives way to another page's, or whose words change, is not the end of it: looked at after a moment.
      if (timer !== null) return;
      if (said === standing.size > 0) return;
      timer = setTimeout(() => {
        timer = null;
        const [front] = [...standing].sort(([a], [b]) => (order.get(b) ?? 0) - (order.get(a) ?? 0));
        if (front && !said) say(front[1]);
        said = front !== undefined;
      }, VOICE_AFTER_MS);
    },
  };
}
