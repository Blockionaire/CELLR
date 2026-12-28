import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/admin/service", () => ({}));
const { SignUpWatch, personLimitText, warningText } = await import("./_watch");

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
  ai_deleted_month: 1_250_000,
  counting: true,
  holds_unsettled: 7,
  ai_no_hold: 3,
  ai_no_hold_usd: 420_000,
};
const NONE = { daily: null, monthly: null, start: null };
const html = (watch: Parameters<typeof SignUpWatch>[0]["watch"], personLimits = NONE as Limits) =>
  renderToStaticMarkup(<SignUpWatch watch={watch} personLimits={personLimits} />);
type Limits = Parameters<typeof SignUpWatch>[0]["personLimits"];

describe("what /admin says about an open sign-up", () => {
  it("quiet: it says so, with the numbers", () => {
    const page = html(
      { numbers, warnings: [] },
      { daily: 2_000_000, monthly: 3_000_000, start: 4_000_000 },
    );
    expect(page).toContain("Nothing unusual.");
    expect(page).toContain("Unfinished accounts");
    expect(page).toContain("Per person: $2.0000 a day, $3.0000 a month, after the first $4.0000");
    expect(page).toMatch(/AI this month, deleted accounts.*\$1\.2500/s);
    expect(page).toMatch(/AI calls never settled.*>7</s);
    expect(page).toMatch(/AI spent outside the limits.*\$0\.4200.*3 paid calls/s);
    expect(page).not.toContain("Not counted");
  });

  it("codes not counted yet: it says so instead of showing none", () => {
    const off = { ...numbers, counting: false, codes_24h: 0, codes_1h: 0, refused_24h: 0 };
    const page = html({ numbers: off, warnings: [{ kind: "not-counting" }] });
    expect(page).toContain("not counted yet, and nobody is refused");
    expect(page).toContain('href="/admin/system/health"');
    expect(page.match(/Not counted/g)).toHaveLength(2);
  });

  it("the limits per person in words, whichever are set", () => {
    expect(personLimitText({ ...NONE, monthly: 3_000_000 } as Limits)).toBe("$3.0000 a month");
    expect(personLimitText({ ...NONE, start: 4_000_000 } as Limits)).toContain("no limit set");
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
    const page = html({ numbers, warnings: [...warnings] });
    expect(page).not.toContain("Nothing unusual.");
    expect(page.match(/data-tone="warn"/g)).toHaveLength(warnings.length);
    expect(page).toContain("83.0% of today&#x27;s limit");
    expect(page).toContain("Per person: no limit set");
    for (const w of warnings) expect(warningText(w).href).toMatch(/^\/admin\/(ai|users)$/);
  });

  it("not there, failed or not configured: it says which, and shows no zeroes", () => {
    expect(html("missing")).toContain("20270111000092_open_signup_guards.sql");
    expect(html("failed")).toContain("could not be read");
    expect(html(null)).toContain("SUPABASE_SERVICE_ROLE_KEY");
    for (const w of ["missing", "failed", null] as const)
      expect(html(w)).not.toContain("New accounts, 24 hours");
  });
});
