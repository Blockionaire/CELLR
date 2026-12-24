"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { adminReports, getAdminSession } from "@/server/admin/service";

async function admin() {
  const session = await getAdminSession();
  if (!session) notFound();
  return session;
}

/** The one action of /admin/reports: mark a report handled, with an optional note, or open it again. */
export async function setReportAction(form: FormData) {
  const session = await admin();
  const parsed = adminReports.schema.safeParse({
    id: String(form.get("id") ?? ""),
    state: String(form.get("state") ?? ""),
    note: String(form.get("note") ?? ""),
  });
  // the outcome first, the redirect after: a redirect throws, and must not be caught as a failure
  let outcome = "Not saved: that is not a report.";
  if (parsed.success)
    try {
      const done = await adminReports.set(session, parsed.data);
      outcome =
        done === true
          ? parsed.data.state === "handled"
            ? "Saved: the report is handled."
            : "Saved: the report is open again."
          : "Not saved: the report is gone, or a newer one about the same thing is open.";
    } catch {
      outcome = "Not saved: the report could not be changed. Try again.";
    }
  revalidatePath("/admin/reports");
  redirect(`/admin/reports?msg=${encodeURIComponent(outcome)}`);
}
