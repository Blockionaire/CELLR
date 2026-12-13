"use server";

import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  SHARED_RACK_EXTENSION_REASONS,
  SHARED_RACK_REQUEST_KINDS,
  type SharedRackExtensionReason,
  type SharedRackRequestKind,
} from "@cellr/domain";
import {
  getAdminSession,
  sharedRackRequests,
  type SharedRackStepResult,
} from "@/server/admin/service";
import { isProductionBuild } from "@/lib/public-env";
import { PERSON_COOKIE, PRIVACY_PATH, PERSON_MAX } from "./person";

/**
 * System › Privacy's actions: a privacy request about shared racks, from receipt to closing, without SQL. Each checks
 * the admin session again (never trusting the page that showed the form). The person the admin typed is kept in a
 * short-lived, http-only cookie for this page only, never in a URL (a URL ends up in logs and in history); only the
 * outcome's kind travels in the URL, and the page turns it into words.
 */

async function admin() {
  const session = await getAdminSession();
  if (!session) notFound();
  return session;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const field = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};
const requestOf = (form: FormData) => {
  const id = field(form, "request");
  return UUID.test(id) ? id : null;
};
async function person() {
  const v = (await cookies()).get(PERSON_COOKIE)?.value ?? "";
  return v && v.length <= PERSON_MAX ? v : null;
}
function done(result: SharedRackStepResult | "invalid"): never {
  revalidatePath(PRIVACY_PATH);
  const kind =
    result === null ? "no_service_role" : typeof result === "string" ? result : result.outcome;
  redirect(`${PRIVACY_PATH}?result=${kind}`);
}

export async function lookUpPersonAction(form: FormData) {
  const session = await admin();
  void session;
  const typed = field(form, "person");
  if (!typed || typed.length > PERSON_MAX) done("invalid");
  (await cookies()).set(PERSON_COOKIE, typed, {
    httpOnly: true,
    sameSite: "strict",
    // from the build, never from a request header a proxy (or a client) sets: every production build is served over
    // https (a browser keeps a Secure cookie on http://localhost too, for `next start` on a local machine)
    secure: isProductionBuild(),
    path: PRIVACY_PATH,
    maxAge: 15 * 60,
  });
  redirect(PRIVACY_PATH);
}

export async function forgetPersonAction() {
  const session = await admin();
  void session;
  (await cookies()).delete({ name: PERSON_COOKIE, path: PRIVACY_PATH });
  redirect(PRIVACY_PATH);
}

export async function openRequestAction(form: FormData) {
  const session = await admin();
  const who = await person();
  const kind = field(form, "kind") as SharedRackRequestKind;
  const day = field(form, "receivedOn");
  if (!who || !SHARED_RACK_REQUEST_KINDS.includes(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(day))
    done("invalid");
  const now = new Date();
  // the day it was received; today counts from now (a request is never received in the future)
  const received = day === now.toISOString().slice(0, 10) ? now : new Date(`${day}T00:00:00Z`);
  // ...and not before the latest deadline a request can have (three months: the database refuses it too)
  const earliest = new Date(now);
  earliest.setUTCMonth(earliest.getUTCMonth() - 3);
  if (Number.isNaN(received.getTime()) || received > now || received < earliest) done("invalid");
  done(await sharedRackRequests.open(session, who, kind, received));
}

export async function verifyIdentityAction(form: FormData) {
  const session = await admin();
  const id = requestOf(form);
  if (!id) done("invalid");
  done(await sharedRackRequests.verify(session, id));
}

export async function extendRequestAction(form: FormData) {
  const session = await admin();
  const id = requestOf(form);
  const reason = field(form, "reason") as SharedRackExtensionReason;
  const months = Number(field(form, "months"));
  if (!id || !SHARED_RACK_EXTENSION_REASONS.includes(reason) || (months !== 1 && months !== 2))
    done("invalid");
  done(await sharedRackRequests.extend(session, id, reason, months));
}

export async function decideRequestAction(form: FormData) {
  const session = await admin();
  const id = requestOf(form);
  const decision = field(form, "decision");
  if (!id || (decision !== "grant" && decision !== "refuse")) done("invalid");
  done(await sharedRackRequests.decide(session, id, decision === "grant"));
}

export async function closeRequestAction(form: FormData) {
  const session = await admin();
  const id = requestOf(form);
  if (!id) done("invalid");
  done(await sharedRackRequests.close(session, id));
}

export async function removePersonAction(form: FormData) {
  const session = await admin();
  const who = await person();
  if (!who || field(form, "confirm") !== "remove") done("invalid");
  done(await sharedRackRequests.removePerson(session, who));
}
