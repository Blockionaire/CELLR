import type { Transition } from "motion/react";

/**
 * Animation language (docs/00-architecture-plan.md §7.4).
 * Motion explains hierarchy or physicality, or it does not ship. Under prefers-reduced-motion the
 * app-wide <MotionConfig reducedMotion="user"> drops transforms and keeps opacity — a plain fade.
 */
export const spring = {
  /** toggles, chips, small moves */
  snap: { type: "spring", stiffness: 420, damping: 34 } satisfies Transition,
  /** sheets, card → detail (~320 ms) */
  glide: { type: "spring", stiffness: 240, damping: 30 } satisfies Transition,
} as const;

export const fade: Transition = { duration: 0.15, ease: [0.2, 0.8, 0.2, 1] };

/**
 * Design System 2.0: the three durations of design-system-2.css, in seconds for motion. A change of state a finger
 * caused is `quick`; a panel that swaps or a sheet's content is `base`; an object that travels is `slow`.
 */
export const duration = { quick: 0.15, base: 0.22, slow: 0.42 } as const;
/** `--ease-cellr` as motion wants it. */
export const easeCellr = [0.2, 0.8, 0.2, 1] as const;
