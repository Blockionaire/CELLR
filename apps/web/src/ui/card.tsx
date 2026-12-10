import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

/**
 * Design System 2.0: the one card. Before it, the recipe (`rounded-card` + `bg-surface` + a border + a shadow) was
 * written out by hand in 83 places, each a little different. Exported as a class recipe too, so a link or a button
 * can be a card (`<Link className={cardStyles({ interactive: true })}>`), as with `buttonStyles`.
 *
 * Elevation is chosen here, never by adding a shadow class beside it: flat (a hairline), raised (as cards are
 * today) or floating (something you can pick up).
 */
const card = cva("relative block min-w-0 text-ink", {
  variants: {
    variant: {
      /** a white (noir: glass) card on the page */
      plain: "rounded-card border border-hairline bg-surface",
      /** a quieter block inside a card or a sheet */
      tile: "rounded-tile bg-raised",
      /** the deep-wine card that leads a screen; the same in both themes. One per screen. */
      hero: "rounded-card bg-hero text-hero-ink",
      /** an empty place that asks to be filled */
      ghost: "rounded-card border border-dashed border-hairline",
    },
    elevation: { flat: "", raised: "shadow-raised", floating: "shadow-floating" },
    padding: { none: "", sm: "p-card-sm", md: "p-card", lg: "p-card-lg" },
    interactive: {
      true: "cursor-pointer select-none transition-[transform,box-shadow,background-color] duration-quick ease-cellr active:scale-[0.985] motion-reduce:active:scale-100",
      false: "",
    },
  },
  compoundVariants: [
    { variant: "plain", interactive: true, className: "hover:shadow-floating" },
    { variant: "tile", interactive: true, className: "hover:brightness-[1.03]" },
  ],
  defaultVariants: { variant: "plain", padding: "md", interactive: false },
});

export type CardVariants = VariantProps<typeof card>;

/**
 * The card as classes. A plain or hero card is raised unless told otherwise; a tile or a ghost lies flat (a block
 * inside a card casts no shadow of its own). Decided here rather than by one shadow class overruling another, which
 * the order of a stylesheet would settle, not the order of the classes.
 */
export function cardStyles({
  variant,
  elevation,
  className,
  ...rest
}: CardVariants & { className?: string | undefined } = {}) {
  const lying = variant === "tile" || variant === "ghost";
  return cn(
    card({ variant, elevation: elevation ?? (lying ? "flat" : "raised"), ...rest }),
    className,
  );
}

export type CardProps = HTMLAttributes<HTMLDivElement> & CardVariants;

export function Card({ variant, elevation, padding, interactive, className, ...rest }: CardProps) {
  return (
    <div
      className={cardStyles({ variant, elevation, padding, interactive, className })}
      {...rest}
    />
  );
}
