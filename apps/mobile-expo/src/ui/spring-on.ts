/**
 * When a toggle's symbol springs (ui/floating.tsx RoundButton, the heart): only as it turns on, from off, and not
 * under Reduce Motion. Everything else (turning off, a failed write turning it back, the page opening already on)
 * leaves the symbol at its own size at once, also when it was mid-spring. Plain TypeScript, so it is tested in Node.
 */
export function springsOn(before: boolean | undefined, now: boolean | undefined, reduced: boolean) {
  return !reduced && before === false && now === true;
}
