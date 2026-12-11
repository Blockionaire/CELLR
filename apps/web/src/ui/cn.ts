import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach tailwind-merge our custom type scale and radii so `text-small` never clobbers `text-ink`.
const twMerge = extendTailwindMerge({
  extend: {
    // Design System 2.0's named spaces, so `p-card` and a later `p-0` are known to be the same property.
    theme: { spacing: ["gutter", "section", "card-sm", "card", "card-lg"] },
    classGroups: {
      "font-size": [
        { text: ["micro", "caption", "small", "body", "title", "headline", "display"] },
      ],
      rounded: [{ rounded: ["chip", "control", "tile", "card", "sheet"] }],
      // Design System 2.0's new names only. `shadow-raised` is deliberately not taught here: it would change how
      // existing class lists merge, and no existing screen may look different because of the new tokens.
      shadow: [{ shadow: ["floating", "overlay"] }],
      duration: [{ duration: ["quick", "base", "slow"] }],
    },
  },
});

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
