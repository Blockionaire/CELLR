import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/service", () => ({}));
const { SignUpWatch, warningText } = await import("./_watch");

const numbers = {
  accounts_1h: 1,
  accounts_24h: 4,
  accounts_week_before: 9,
  unfinished: 2,
  codes_1h: 3,
  codes_24h: 12,
  refused_24h: 5,
  code_address_hour: 2,
  ai_person_day: 250_000,
};
const html = (watch: Parameters<typeof SignUpWatch>[0]["watch"], personLimit: number | null) =>
  renderToStaticMarkup(<SignUpWatch watch={watch} personLimit={personLimit} />);

describe("what /admin says about an open sign-up", () => {
  it("quiet: it says so, with the numbers", () => {
    const page = html({ numbers, warnings: [] }, 2_000_000);
    expect(page).toContain("Nothing unusual.");
    expect(page).toContain("Unfinished accounts");
    expect(page).toContain("Limit per person: $2.0000 a day");
  });

  it("every warning is a sentence with its numbers and a page to open", () => {
    const warnings = [
      { kind: "budget-unset" },
      { kind: "budget", period: "day", share: 0.83 },
      { kind: "codes", hour: 22, day: 71 },
      { kind: "address", hour: 25 },
      { kind: "accounts", hour: 12, day: 30, usual: 1 },
      { kind: "refused", day: 26 },
    ] as const;
    const page = html({ numbers, warnings: [...warnings] }, null);
    expect(page).not.toContain("Nothing unusual.");
    expect(page.match(/data-tone="warn"/g)).toHaveLength(warnings.length);
    expect(page).toContain("83.0% of today&#x27;s limit");
    expect(page).toContain("No limit per person set");
    for (const w of warnings) expect(warningText(w).href).toMatch(/^\/admin\/(ai|users)$/);
  });

  it("not there, failed or not configured: it says which, and shows no zeroes", () => {
    expect(html("missing", null)).toContain("20270111000092_open_signup_guards.sql");
    expect(html("failed", null)).toContain("could not be read");
    expect(html(null, null)).toContain("SUPABASE_SERVICE_ROLE_KEY");
    for (const w of ["missing", "failed", null] as const)
      expect(html(w, null)).not.toContain("New accounts, 24 hours");
  });
});
