/** "27 December at 21:14", in the person's language and their phone's own clock: from when a saved copy is. */
export function savedWhen(at: number, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(at);
  } catch {
    // no `Intl` on this phone: the date and time as numbers, which both languages read the same
    const d = new Date(at);
    const two = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
  }
}
