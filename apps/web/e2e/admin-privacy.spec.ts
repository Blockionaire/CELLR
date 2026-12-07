import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { adminContext, ADMIN_ID } from "./admin-session";
import { arrive, sql } from "./helpers";

/**
 * System › Privacy (ADR-010 §15.5, migration 0066): a privacy request about Shared Racks, handled without SQL. Closed
 * (a real 404, nothing of the page) for anyone who is not an admin. An admin names the person by their account name
 * and takes a request from receipt to closing: register, a grant refused until identity is verified, verify, grant,
 * close. The register records which admin decided and closed it. The page never shows anything of the person beyond
 * what the admin typed: not their id, e-mail or name.
 */
test.skip(({ isMobile }) => isMobile, "the admin dashboard is desktop-first: the desktop project");

const PAGE = "/admin/system/privacy";

test("a signed-in person who is not an admin gets a real 404 and nothing of the page", async ({
  page,
}) => {
  await arrive(page, "notprivacyadmin");
  expect((await page.goto(PAGE))?.status()).toBe(404);
  const html = await (await page.request.get(PAGE)).text();
  const rsc = await page.request.get(PAGE, { headers: { RSC: "1" } });
  expect(rsc.status()).toBe(404);
  for (const secret of ["Privacy requests", "privacy-person", "Remove from every shared rack"]) {
    expect(html).not.toContain(secret);
    expect(await rsc.text()).not.toContain(secret);
  }
});

test("an admin takes a request from receipt to closing, and sees nothing of the person", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  // the person: an account with a handle and a distinctive name (created directly: they never sign in here)
  const id = randomUUID();
  const handle = `dsar_${id.slice(0, 8)}`;
  const email = `dsar-${id.slice(0, 8)}@cellr.invalid`;
  const name = `Zelda Privacyperson ${id.slice(0, 4)}`;
  await sql("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  await sql("update public.profiles set handle = $2, display_name = $3 where id = $1", [
    id,
    handle,
    name,
  ]);

  const { page, close } = await adminContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    await page.goto(PAGE);
    await page.getByTestId("privacy-person").fill(`@${handle}`);
    await page.getByTestId("privacy-look-up").click();
    await expect(page.getByTestId("privacy-no-requests")).toBeVisible();
    // the person typed is never in the address
    expect(page.url()).not.toContain(handle);

    await page.getByTestId("privacy-kind").selectOption("access");
    await page.getByTestId("privacy-open").click();
    await expect(page.getByTestId("privacy-message")).toContainText("registered");
    const request = page.getByTestId("privacy-request");
    await expect(request).toHaveCount(1);
    await expect(request).toHaveAttribute("data-status", "open");

    // a grant waits for a verified identity
    await page.getByTestId("privacy-grant").click();
    await expect(page.getByTestId("privacy-message")).toContainText("Verify the person");
    await expect(request).toHaveAttribute("data-status", "open");

    await page.getByTestId("privacy-verify").click();
    await expect(page.getByTestId("privacy-message")).toContainText("verified");
    await page.getByTestId("privacy-grant").click();
    await expect(page.getByTestId("privacy-message")).toContainText("Granted");
    await expect(request).toHaveAttribute("data-status", "granted");

    // nothing of the person beyond what was typed, in the page or in what the server sent
    const html = await page.content();
    for (const shown of [id, email, name]) expect(html).not.toContain(shown);

    await page.getByTestId("privacy-close").click();
    await expect(page.getByTestId("privacy-message")).toContainText("Closed");
    await expect(page.getByTestId("privacy-no-requests")).toBeVisible();

    const [row] = await sql<{ status: string; by: boolean; verified: boolean }>(
      `select status, (decided_by = $2 and closed_by = $2) as by, identity_verified_at is not null as verified
         from private.shared_rack_privacy_requests where user_id = $1`,
      [id, ADMIN_ID],
    );
    expect(row).toEqual({ status: "closed", by: true, verified: true });

    await page.getByTestId("privacy-clear").click();
    await expect(page.getByTestId("privacy-person")).toHaveValue("");
  } finally {
    await close();
    // the account's deletion takes its requests with it
    await sql("delete from auth.users where id = $1", [id]);
  }
});
