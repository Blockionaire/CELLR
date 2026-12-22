import { Redirect } from "expo-router";

/**
 * The Scan tab's place in the tab bar. Pressing the tab opens the scanner as a modal instead ((tabs)/_layout.tsx);
 * a link that lands here goes there too.
 */
export default function ScanEntry() {
  return <Redirect href="/scan" />;
}
