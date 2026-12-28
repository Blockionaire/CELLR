import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular";
import { Geist_500Medium } from "@expo-google-fonts/geist/500Medium";
import { Geist_600SemiBold } from "@expo-google-fonts/geist/600SemiBold";
import { InstrumentSerif_400Regular } from "@expo-google-fonts/instrument-serif/400Regular";
import { InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif/400Regular_Italic";
import { useFonts } from "expo-font";
import { useEffect, useState } from "react";
import { FONTS_AT_MOST } from "./boot-model";
import { fonts } from "./tokens";

/**
 * The web's two families, Geist and Instrument Serif (both SIL Open Font License 1.1), as static TrueType files
 * from Expo's Google Fonts packages: iOS cannot load the web's WOFF2 files (`@fontsource*`). Only the weights the
 * app uses are bundled. The names are the ones tokens.ts gives.
 */
const SOURCES = {
  [fonts.sans]: Geist_400Regular,
  [fonts.sansMedium]: Geist_500Medium,
  [fonts.sansSemiBold]: Geist_600SemiBold,
  [fonts.display]: InstrumentSerif_400Regular,
  [fonts.displayItalic]: InstrumentSerif_400Regular_Italic,
};

/**
 * True once the fonts are ready, once loading them failed, or once that has taken too long: the app then shows the
 * system font, not nothing.
 */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts(SOURCES);
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), FONTS_AT_MOST);
    return () => clearTimeout(timer);
  }, []);
  return loaded || error !== null || late;
}
