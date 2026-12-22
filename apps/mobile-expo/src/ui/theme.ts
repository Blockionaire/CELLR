import { StyleSheet } from "react-native";

/** A handful of colours and shared styles: enough for a proof, not a design system. */
export const colors = {
  background: "#14100f",
  surface: "#211a18",
  border: "#3a2e2a",
  text: "#f4ece6",
  muted: "#b3a39a",
  accent: "#c9a46a",
  danger: "#e38b7a",
} as const;

export const shared = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
  title: { color: colors.text, fontSize: 28, fontWeight: "600" },
  body: { color: colors.text, fontSize: 16, lineHeight: 22 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: colors.background, fontSize: 16, fontWeight: "600" },
  link: { color: colors.accent, fontSize: 15 },
});
