import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SIGN_IN_CODE, SIGN_IN_CODE_EXAMPLE } from "@cellr/domain";
import { CodeField } from "@/ui/field";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";

/**
 * Sign-in codes of 6 to 8 digits on the web: what the two routes that take a code let through, the field, and that
 * both forms ask the domain when a code may be sent by itself (the typing itself is in e2e/smoke.spec.ts).
 */
const seen = vi.hoisted(() => ({ signIn: [] as string[], pin: [] as string[] }));
vi.mock("@/server/services", () => ({
  getAuthService: async () => ({
    verifyCode: async ({ code }: { code: string }) => {
      seen.signIn.push(code);
      return { pin: { ready: true, enabled: false } };
    },
  }),
  servicesFor: () => ({
    pin: {
      confirmCode: async (code: string) => {
        seen.pin.push(code);
        return { ready: true, enabled: false, confirmed: true };
      },
    },
  }),
}));
vi.mock("@/server/http", async (original) => ({
  ...(await original<typeof import("@/server/http")>()),
  // who is signed in is not what is tested here; the body is read and checked by the real readJson
  open: (handler: (input: { request: Request }) => unknown) => (request: Request) =>
    handler({ request }),
  authed: (handler: (input: { request: Request; ctx: object }) => unknown) => (request: Request) =>
    handler({ request, ctx: {} }),
}));

const { POST: verify } = await import("@/app/api/v1/auth/otp/verify/route");
const { POST: confirm } = await import("@/app/api/v1/me/pin/confirm/route");
type Route = (request: Request) => Promise<unknown>;
const call = (route: unknown, body: object) =>
  (route as Route)(
    new Request("https://cellr.test/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  seen.signIn.length = 0;
  seen.pin.length = 0;
});

describe("the routes that take a code", () => {
  it.each([
    ["123456", "123456"],
    ["1234 5678", "12345678"],
  ])("let %s through", async (typed, code) => {
    await call(verify, { email: "a@example.com", code: typed });
    await call(confirm, { code: typed });
    expect(seen).toEqual({ signIn: [code], pin: [code] });
  });

  it.each(["12345", "123456789"])("refuse %s before it uses up a try", async (code) => {
    await expect(call(verify, { email: "a@example.com", code })).rejects.toThrow();
    await expect(call(confirm, { code })).rejects.toThrow();
    expect(seen).toEqual({ signIn: [], pin: [] });
  });
});

describe("the field", () => {
  const html = renderToStaticMarkup(<CodeField label="Code" />);
  const max = Number(/maxlength="(\d+)"/i.exec(html)?.[1]);

  it("has room for the longest code as people paste it, and is filled in by the phone", () => {
    expect(max).toBeGreaterThanOrEqual("12 34 56 78".length);
    expect(html).toMatch(/autocomplete="one-time-code"/i);
    expect(html).toMatch(/inputmode="numeric"/i);
    expect(html).toContain(`placeholder="${SIGN_IN_CODE_EXAMPLE}"`);
  });
});

describe("one place decides the length", () => {
  const read = (file: string) =>
    readFileSync(path.resolve(import.meta.dirname, file), "utf8").replaceAll("\r\n", "\n");

  it.each(["sign-in-form.tsx", "pin-step-up.tsx"])("%s asks the domain", (file) => {
    const source = read(file);
    expect(source).toContain("if (isCompleteSignInCode(value)) void");
    expect(source).toContain("OtpCodeSchema.safeParse(raw)");
    expect(source).not.toMatch(/\\d\{/);
  });

  it("is the length the local Supabase sends", () => {
    const config = read("../../../../../supabase/config.toml");
    const email = config.slice(config.indexOf("\n[auth.email]\n"));
    expect(Number(/\notp_length = (\d+)\n/.exec(email)?.[1])).toBe(SIGN_IN_CODE.sent);
  });

  it("is not in the texts, which would be wrong after a change", () => {
    for (const { signIn, pin, errors } of [en, nl])
      for (const text of [
        signIn.emailHint,
        signIn.codeSubtitle,
        signIn.codeLabel,
        pin.stepUpBody,
        pin.stepUpSent,
        pin.stepUpCode,
        errors.known.otpCode,
      ])
        expect(text).not.toMatch(/\d|\bsix\b|\bzes/i);
  });
});
