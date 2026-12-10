/**
 * The full privacy notice for shared racks (`sharedRacks.privacy.page`): each section and its paragraphs, by key. The
 * same keys exist in every language (checked by its test), so the page renders from this list alone.
 */
export const PRIVACY_NOTICE_SECTIONS = [
  { title: "who.title", paragraphs: ["who.1"] },
  { title: "see.title", paragraphs: ["see.1", "see.2", "see.3", "see.4", "see.5"] },
  { title: "private.title", paragraphs: ["private.1"] },
  { title: "why.title", paragraphs: ["why.1", "why.2"] },
  {
    title: "howLong.title",
    paragraphs: [
      "howLong.1",
      "howLong.2",
      "howLong.3",
      "howLong.4",
      "howLong.7",
      "howLong.5",
      "howLong.8",
      "howLong.6",
    ],
  },
  {
    title: "leaving.title",
    paragraphs: ["leaving.1", "leaving.2", "leaving.3", "leaving.4", "leaving.5"],
  },
  {
    title: "rights.title",
    paragraphs: ["rights.1", "rights.2", "rights.3", "rights.4", "rights.5", "rights.6"],
  },
] as const;

/** Where the full notice is (behind the same gate as the rest of shared racks). */
export const PRIVACY_NOTICE_PATH = "/shared-racks/privacy";
