import { HOLD_HOURS, SPOTS, type Signup } from "./waitlist";

export interface Mail {
  subject: string;
  text: string;
  html: string;
}

/** The one e-mail the site sends: confirm your address. Sent again it is a reminder of the same link. */
export function confirmation(
  signup: Pick<Signup, "founder" | "link" | "confirmed_at">,
  site: string,
): Mail {
  const open = `${site}/#confirm=${signup.link}`;
  const leave = `${site}/#leave=${signup.link}`;
  const { founder } = signup;
  const done = signup.confirmed_at !== null;
  const title = founder ? `Founder ${founder} of ${SPOTS}` : "You’re on the waitlist";
  const subject = done
    ? "Your place on the CELLR list"
    : founder
      ? `Confirm your spot: founder ${founder} of ${SPOTS}`
      : "Confirm your place on the CELLR waitlist";
  const lead = done
    ? "You’re confirmed. Open your spot with the button below."
    : founder
      ? `Your founder number is held for ${HOLD_HOURS} hours. Confirm your email address to keep it.`
      : "Confirm your email address, and we’ll email you when CELLR is ready.";
  const button = done ? "See your spot" : founder ? "Confirm my spot" : "Confirm my place";
  const why =
    "You get this email because this address was filled in on the CELLR website. Wasn’t that you? Then do nothing, and we delete it.";
  return {
    subject,
    text: `${title}\n\n${lead}\n\n${button}: ${open}\n\n${why}\nLeave the list: ${leave}\n`,
    // Mail programs know little CSS: tables, inline styles, no fonts of our own.
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><title>${subject}</title></head>
<body style="margin:0;background:#0e090b"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0e090b"><tr><td align="center" style="padding:36px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#3a131d;border-radius:24px"><tr><td align="center" style="padding:40px 28px;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#f4ece6">
<p style="margin:0 0 28px;font-size:15px;letter-spacing:6px;color:#e6c98e">CELLR</p>
<h1 style="margin:0 0 14px;font:400 34px/1.1 Georgia,'Times New Roman',serif;color:#f4ece6">${title}</h1>
<p style="margin:0 0 28px;font-size:16px;line-height:1.5;color:#ecd9d0">${lead}</p>
<a href="${open}" style="display:inline-block;padding:16px 28px;border-radius:99px;background:#d9b873;color:#1a1012;font-size:16px;font-weight:600;text-decoration:none">${button}</a>
</td></tr></table>
<p style="max-width:440px;margin:24px auto 0;font:13px/1.5 -apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#b5a8a3">${why}<br><a href="${leave}" style="color:#b5a8a3">Leave the list</a></p>
</td></tr></table></body></html>`,
  };
}

/** Hands the e-mail to Resend. False when it is not set up or Resend refuses: the hourly round tries again. */
export async function send(env: Env, signup: Signup, site: string): Promise<boolean> {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return false;
  const mail = confirmation(signup, site);
  try {
    const answer = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [signup.email],
        ...mail,
        headers: {
          "List-Unsubscribe": `<${site}/api/waitlist/leave?link=${signup.link}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (answer.ok) return true;
    // The status only: Resend's answer can repeat the address, and logs are not a place for addresses.
    console.error(JSON.stringify({ message: "confirmation refused", status: answer.status }));
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "confirmation failed",
        error: error instanceof Error ? error.name : "unknown",
      }),
    );
  }
  return false;
}
