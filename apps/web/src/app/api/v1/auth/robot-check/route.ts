import { DomainError } from "@cellr/domain";
import { robotCheckCsp, robotCheckHtml, robotCheckLook } from "@/server/auth/robot-check-page";
import { getTurnstileSiteKey } from "@/server/env";
import { open } from "@/server/http";
import { baseHeaders } from "@/server/http-response";

/**
 * GET ?lang&theme → the robot check, as a small page of its own (server/auth/robot-check-page.ts), shown in a frame by
 * the web's sign-in and in a web view by the iPhone app. Under /api, so that neither the proxy's session nor the web
 * app's own scripts and policy are part of it. Not there (404) while there is no check.
 */
export const GET = open(async ({ request }) => {
  const siteKey = getTurnstileSiteKey();
  if (!siteKey) throw new DomainError("NOT_FOUND");
  const nonce = btoa(crypto.randomUUID());
  const html = robotCheckHtml(siteKey, robotCheckLook(new URL(request.url).searchParams), nonce);
  return new Response(html, {
    headers: baseHeaders({
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": robotCheckCsp(nonce),
    }),
  });
});
