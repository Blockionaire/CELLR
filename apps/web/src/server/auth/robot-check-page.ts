import "server-only";

/** Where Turnstile's script and its box come from: the one origin Cloudflare documents, in the two places it names. */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export interface RobotCheckLook {
  lang: "en" | "nl";
  theme: "light" | "dark" | "auto";
}

/**
 * The look asked for in the page's address (`?lang=nl&theme=dark`); anything else falls back. Only these fixed words
 * ever reach the page, never what the address says.
 */
export function robotCheckLook(query: URLSearchParams): RobotCheckLook {
  const theme = query.get("theme");
  return {
    lang: query.get("lang") === "nl" ? "nl" : "en",
    theme: theme === "light" || theme === "dark" ? theme : "auto",
  };
}

/**
 * The page's own policy, for this page alone: its one inline script and style by nonce, Cloudflare's script because
 * that script adds it (`strict-dynamic`, which Cloudflare documents as supported), and Cloudflare's box in a frame.
 * Nothing else can be loaded, sent or framed from it, and only CELLR itself may frame it.
 */
export function robotCheckCsp(nonce: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'", // Turnstile sizes its box with style attributes; they cannot run code
    `frame-src ${TURNSTILE_ORIGIN}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
}

/**
 * What runs in the page. It draws Turnstile, which shows nothing unless Cloudflare wants the person to do something,
 * and says how it goes (`RobotCheckMessageSchema` in the domain) to the app's web view or to the CELLR page around it.
 *
 * One token, and the page is done: whoever shows it opens it afresh for every code, so a token is never used twice and
 * never too old. Turnstile tries again by itself; a second failure while it asks nothing of the person ends it, and one
 * that trying again cannot cure (a wrong site key, a host name missing from Cloudflare's list, a wrong clock) at once.
 *
 * Plain JavaScript as text, because the page has no build of its own; robot-check-page.test.ts runs it.
 */
export const ROBOT_CHECK_SCRIPT = `(function (config) {
  var done = false, asked = false, errors = 0;
  function say(message) {
    if (done) return;
    done = message.type === "token" || message.type === "failed";
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
    else if (window.parent !== window)
      window.parent.postMessage({ cellrRobotCheck: message }, window.location.origin);
  }
  function failed() { say({ type: "failed" }); }
  window.cellrRobotCheck = function () {
    try {
      var id = window.turnstile.render("#check", {
        sitekey: config.sitekey,
        language: config.lang,
        theme: config.theme,
        size: window.innerWidth < 300 ? "compact" : "flexible",
        appearance: "interaction-only",
        "retry-interval": 1000,
        callback: function (token) { say({ type: "token", token: token }); },
        "before-interactive-callback": function () { asked = true; say({ type: "asks" }); },
        "unsupported-callback": failed,
        "error-callback": function (code) {
          errors += 1;
          if (/^(1101|1102|200100|400)/.test(String(code)) || errors > (asked ? 4 : 1)) failed();
          return true;
        }
      });
      if (!id) failed();
    } catch (e) { failed(); }
  };
  say({ type: "ready" });
  var script = document.createElement("script");
  script.src = config.src;
  script.async = true;
  script.nonce = config.nonce;
  script.onerror = failed;
  document.head.appendChild(script);
})`;

const TITLE = { en: "Robot check", nl: "Robotcontrole" } as const;

/** The whole page: an empty box and the script. No CELLR code, no session, no address, nothing about anyone. */
export function robotCheckHtml(siteKey: string, look: RobotCheckLook, nonce: string): string {
  const config = JSON.stringify({
    sitekey: siteKey,
    ...look,
    nonce,
    src: `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit&onload=cellrRobotCheck`,
  }).replaceAll("<", "\\u003c");
  const scheme = look.theme === "auto" ? "light dark" : look.theme;
  return `<!doctype html>
<html lang="${look.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE[look.lang]}</title>
<style nonce="${nonce}">
:root { color-scheme: ${scheme}; }
html, body { margin: 0; background: transparent; }
#check { display: flex; justify-content: center; }
#check > div { width: 100%; }
</style>
</head>
<body>
<main id="check"></main>
<script nonce="${nonce}">${ROBOT_CHECK_SCRIPT}(${config});</script>
</body>
</html>
`;
}
