import type { ReactNode } from "react";
import { cn } from "./cn";
import { AlertIcon, CheckCircleIcon, CloseIcon, InfoIcon } from "./icons";

type Tone = "neutral" | "info" | "success" | "warning" | "danger";

const TONE: Record<Tone, string> = {
  neutral: "bg-raised text-ink",
  info: "bg-tone-info-bg text-tone-info-ink",
  success: "bg-tone-success-bg text-tone-success-ink",
  warning: "bg-tone-warning-bg text-tone-warning-ink",
  danger: "bg-tone-danger-bg text-tone-danger-ink",
};
const ICON: Record<Tone, typeof InfoIcon> = {
  neutral: InfoIcon,
  info: InfoIcon,
  success: CheckCircleIcon,
  warning: AlertIcon,
  danger: AlertIcon,
};

interface BannerProps {
  tone?: Tone;
  title: string;
  /** One or two sentences: what happened and what the person can do. */
  children?: ReactNode;
  /** A button or a link ("Try again"). */
  action?: ReactNode;
  /** With it, the banner can be put away; the label names the button ("Dismiss"). */
  onDismiss?: () => void;
  dismissLabel?: string;
  /**
   * Interrupts a screen reader at once (role="alert"). Only for something that stops the person going on. Otherwise
   * the banner is announced politely, when the reader is done (role="status").
   */
  urgent?: boolean;
  className?: string;
}

/**
 * Design System 2.0: a message that belongs to the page (offline, a limit reached, an import that finished), where
 * a toast would be gone before it was read. The icon and the title say what kind of message it is; colour repeats it.
 */
export function Banner({
  tone = "neutral",
  title,
  children,
  action,
  onDismiss,
  dismissLabel,
  urgent = false,
  className,
}: BannerProps) {
  const Icon = ICON[tone];
  return (
    <div
      role={urgent ? "alert" : "status"}
      className={cn("flex items-start gap-3 rounded-tile p-card-sm", TONE[tone], className)}
    >
      <Icon size={20} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-small font-medium">{title}</p>
        {children && <div className="mt-0.5 text-small opacity-90">{children}</div>}
        {action && <div className="mt-3">{action}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel}
          className="-mr-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-full opacity-80 transition-opacity duration-quick hover:opacity-100"
        >
          <CloseIcon size={18} />
        </button>
      )}
    </div>
  );
}
