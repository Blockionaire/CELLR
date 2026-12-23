import { cva, type VariantProps } from "class-variance-authority";
import { useTranslations } from "next-intl";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "./cn";

/** Class recipe, exported so links (`<Link className={buttonStyles(…)}>`) look identical to buttons. */
export const buttonStyles = cva(
  [
    "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-medium",
    "transition-[transform,background-color,opacity] duration-150 ease-cellr",
    "active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45",
  ],
  {
    variants: {
      variant: {
        primary: "bg-accent text-accent-ink glow hover:brightness-110",
        secondary: "bg-raised text-ink hover:brightness-[1.04] dark:hover:brightness-110",
        ghost: "text-ink-2 hover:bg-raised hover:text-ink",
        danger: "text-danger hover:bg-raised",
        // Design System 2.0: an action that matters but is not THE action of the screen
        tonal: "bg-accent/10 text-accent-fg hover:bg-accent/15",
      },
      size: {
        sm: "h-9 rounded-full px-4 text-small",
        md: "h-12 rounded-full px-6 text-body",
        lg: "h-14 rounded-full px-7 text-body",
        // Design System 2.0: a round button that holds one icon (give it an aria-label); 44 px and 36 px
        icon: "size-11 rounded-full p-0",
        "icon-sm": "size-9 rounded-full p-0",
      },
      block: { true: "w-full", false: "" },
    },
    defaultVariants: { variant: "primary", size: "md", block: false },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonStyles> {
  loading?: boolean | undefined;
  /** Passed on to the <button> (React 19: a ref is a prop), for a caller that moves focus to it. */
  ref?: Ref<HTMLButtonElement> | undefined;
}

export function Button({
  variant,
  size,
  block,
  loading,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  const tc = useTranslations("common");
  return (
    <button
      type={type}
      className={cn(
        buttonStyles({ variant, size, block }),
        loading && "disabled:opacity-100",
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      <span className={cn("inline-flex items-center gap-2", loading && "invisible")}>
        {children}
      </span>
      {loading && (
        <span
          className="absolute inset-0 grid place-items-center"
          role="status"
          aria-label={tc("loading")}
        >
          <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
        </span>
      )}
    </button>
  );
}
