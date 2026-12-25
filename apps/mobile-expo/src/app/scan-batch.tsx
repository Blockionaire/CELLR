import { ScannerScreen } from "../features/add/scanner-screen";

/** Scan several bottles in a row: the scanner, opened in its Bulk mode (its list is features/add/batch-screen.tsx). */
export default function ScanBatch() {
  return <ScannerScreen mode="bulk" />;
}
