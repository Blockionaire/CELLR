/** The rule of ui/open-once.ts, without React Native: one opening until the screen is in front again. */
export function createOpenOnce(): { open(go: () => void): void; back(): void } {
  let opened = false;
  return {
    open(go) {
      if (opened) return;
      opened = true;
      go();
    },
    back() {
      opened = false;
    },
  };
}
