import { beforeEach, describe, expect, it, vi } from "vitest";

/** What a moderator reads after a decision on a review: always a sentence, never the database's own error. */
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
vi.mock("next/navigation", () => ({ redirect, notFound: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const moderate = vi.fn();
vi.mock("@/server/admin/service", () => ({
  getAdminSession: async () => ({ userId: "admin" }),
  adminReviews: { schema: { safeParse: (data: unknown) => ({ success: true, data }) }, moderate },
}));

const { moderateReviewAction } = await import("./actions");

async function shown() {
  const form = new FormData();
  form.set("reviewId", "00000000-0000-4000-8000-000000000001");
  form.set("action", "restore");
  form.set("reason", "looks fine");
  await expect(moderateReviewAction(form)).rejects.toThrow("NEXT_REDIRECT");
  const url = new URL(redirect.mock.calls.at(-1)![0], "http://localhost");
  return url.searchParams.get("msg");
}

describe("a moderator's decision on a review", () => {
  beforeEach(() => {
    moderate.mockReset();
    redirect.mockClear();
  });

  it("says what the review is now", async () => {
    moderate.mockResolvedValue({ review: "r", status: "published" });
    expect(await shown()).toBe("Saved: the review is published.");
  });

  it.each([
    [
      "the function's own refusal",
      "22023",
      "this review's tasting is gone or changed: it cannot be published again",
    ],
    // it waited for a correction of the wine's maker, which detached the review (0100)
    [
      "the rule on the table",
      "23514",
      'new row for relation "community_reviews" violates check constraint "community_reviews_published_has_tasting"',
    ],
  ])(
    "a review whose tasting is gone, refused by %s: the same sentence",
    async (_by, code, message) => {
      moderate.mockRejectedValue({ code, message });
      expect(await shown()).toBe(
        "Not saved: the review could not be changed (its tasting may be gone).",
      );
      expect(redirect).toHaveBeenCalledTimes(1);
    },
  );
});
