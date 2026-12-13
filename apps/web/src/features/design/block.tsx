import type { ReactNode } from "react";

/** One section of the design gallery. Its title names its picture in the visual regression (e2e-design). */
export function Block({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-hairline py-8">
      <h2 className="font-display text-headline">{title}</h2>
      {note && <p className="mt-1 max-w-prose text-small text-ink-2">{note}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}
