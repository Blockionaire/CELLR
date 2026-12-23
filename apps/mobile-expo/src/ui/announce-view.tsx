import { useAnnounce } from "./announce";

/**
 * Says `message` to VoiceOver when it appears or changes, and draws nothing: beside a view whose
 * `accessibilityLiveRegion` iOS ignores (ui/announce.ts).
 */
export function Announce({ message }: { message: string | null | undefined }) {
  useAnnounce(message);
  return null;
}
