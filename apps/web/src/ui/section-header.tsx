import type { ReactNode } from "react";
import { cn } from "./cn";

interface SectionHeaderProps {
  title: ReactNode;
  /** The small bronze line above the title. */
  eyebrow?: string;
  /** One line under the title. */
  description?: string;
  /** How many things the section holds, shown quietly beside the title. */
  count?: number;
  /** A link or a button at the far end ("See all"). */
  action?: ReactNode;
  /** The heading's level in the page's outline. The look is the same. */
  as?: "h2" | "h3";
  className?: string;
}

/** Design System 2.0: the title of a section of a page. A real heading, with room for one action. */
export function SectionHeader({
  title,
  eyebrow,
  description,
  count,
  action,
  as: Heading = "h2",
  className,
}: SectionHeaderProps) {
  return (
    <div className={cn("flex items-end justify-between gap-4", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
        <Heading className="font-display text-headline text-balance">
          {title}
          {count !== undefined && (
            <span className="ml-2 align-middle font-sans text-small text-ink-3 tnum">{count}</span>
          )}
        </Heading>
        {description && <p className="mt-1 max-w-prose text-small text-ink-2">{description}</p>}
      </div>
      {action && <div className="shrink-0 pb-1">{action}</div>}
    </div>
  );
}
