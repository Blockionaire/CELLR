import { useWindowDimensions } from "react-native";
import { LARGE_TEXT } from "./large-text-model";

/** Whether the person reads at a size at which words go under what they stood beside (large-text-model.ts). */
export const useLargeText = () => useWindowDimensions().fontScale >= LARGE_TEXT;
