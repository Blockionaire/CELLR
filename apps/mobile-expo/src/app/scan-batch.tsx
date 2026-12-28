import { useLocalSearchParams } from "expo-router";
import { ScannerScreen } from "../features/add/scanner-screen";

/**
 * Scan several bottles in a row: the scanner, opened in its Bulk mode (its list is features/add/batch-screen.tsx).
 * `?goOn=1`: with the batch this iPhone still has (features/add/kept-question.tsx).
 */
export default function ScanBatch() {
  const { goOn } = useLocalSearchParams<{ goOn?: string }>();
  return <ScannerScreen goOn={goOn === "1"} mode="bulk" />;
}
