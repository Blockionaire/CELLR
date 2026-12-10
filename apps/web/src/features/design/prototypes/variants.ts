import { NOTES, type ScreenNotes } from "./notes";
import { NOTES_1D } from "./notes-1d";

/**
 * Every prototype screen and the variants of it a reviewer can choose between (Phase 1d). A variant is chosen with
 * `?v=<key>` on the screen's address; without it the screen shows its first variant, which is the recommended one.
 * The Phase 1c prototypes stay selectable (`?v=1c`) so the three states (production, 1c, 1d) can be compared.
 */
export type Screen =
  "home" | "cellar" | "racks" | "wine" | "sommelier" | "insights" | "scan" | "bulk";

export interface Variant {
  key: string;
  /** Short name on the chooser: "A · Editorial". */
  label: string;
  phase: "1c" | "1d";
  /** This variant has a layout for a wide frame as well (`?d=desktop`). */
  desktop?: boolean;
  /** Draws its own navigation and fills the whole phone (the camera). */
  immersive?: boolean;
  notes: ScreenNotes;
}

export const SCREENS: ReadonlyArray<{ key: Screen; label: string; href: string }> = [
  { key: "home", label: "Home", href: "/design/prototypes/home" },
  { key: "cellar", label: "Wijnkelder", href: "/design/prototypes/cellar" },
  { key: "racks", label: "Wijnrekken", href: "/design/prototypes/racks" },
  { key: "wine", label: "Wijndetail", href: "/design/prototypes/wine" },
  { key: "sommelier", label: "AI-sommelier", href: "/design/prototypes/sommelier" },
  { key: "insights", label: "Wijninzichten", href: "/design/prototypes/insights" },
  { key: "scan", label: "Scanner", href: "/design/prototypes/scan" },
  { key: "bulk", label: "Meerdere flessen", href: "/design/prototypes/bulk" },
];

const n = NOTES_1D;

export const VARIANTS: Record<Screen, readonly Variant[]> = {
  home: [
    { key: "a", label: "A · Editorial", phase: "1d", desktop: true, notes: n.homeA },
    { key: "b", label: "B · Kelderblik", phase: "1d", notes: n.homeB },
    { key: "1c", label: "Fase 1c", phase: "1c", notes: NOTES.home },
  ],
  cellar: [
    { key: "a", label: "A · Bestaande kaarten", phase: "1d", desktop: true, notes: n.cellarA },
    { key: "b", label: "B · Schap", phase: "1d", notes: n.cellarB },
    { key: "1c", label: "Fase 1c", phase: "1c", notes: NOTES.cellar },
  ],
  racks: [
    { key: "c", label: "C · Miniatuur", phase: "1d", desktop: true, notes: n.racksC },
    { key: "b", label: "B · Capsules", phase: "1d", notes: n.racksB },
    { key: "a", label: "A · Liggende flessen", phase: "1d", notes: n.racksA },
  ],
  wine: [
    { key: "a", label: "A · Ankers", phase: "1d", desktop: true, notes: n.wineA },
    { key: "b", label: "B · Tabs", phase: "1d", notes: n.wineB },
    { key: "1c", label: "Fase 1c", phase: "1c", notes: NOTES.wine },
  ],
  sommelier: [
    { key: "a", label: "1d", phase: "1d", notes: n.sommelier },
    { key: "1c", label: "Fase 1c", phase: "1c", notes: NOTES.sommelier },
  ],
  insights: [
    { key: "a", label: "1d", phase: "1d", desktop: true, notes: n.insights },
    { key: "1c", label: "Fase 1c", phase: "1c", notes: NOTES.insights },
  ],
  scan: [
    { key: "a", label: "A · Volledig beeld", phase: "1d", immersive: true, notes: n.scanA },
    { key: "b", label: "B · In de app", phase: "1d", notes: n.scanB },
    { key: "1c", label: "Fase 1c", phase: "1c", notes: NOTES.scan },
  ],
  bulk: [{ key: "a", label: "1d", phase: "1d", immersive: true, notes: n.bulk }],
};

export const isScreen = (value: string): value is Screen => SCREENS.some((s) => s.key === value);

/** The variant an address asks for; the screen's first (recommended) one when it asks for none or an unknown one. */
export function variantOf(screen: Screen, asked: string | null | undefined): Variant {
  const all = VARIANTS[screen];
  return all.find((v) => v.key === asked) ?? all[0]!;
}

export const screenOf = (pathname: string): Screen =>
  SCREENS.find((s) => pathname.startsWith(s.href))?.key ?? "home";
