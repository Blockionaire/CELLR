#!/usr/bin/env node
// Copies the web's messages that the iPhone app uses into the app (docs/mobile/NATIVE-APP-PLAN.md §2,
// "Translations"). The web stays the one source of the product's Dutch and English words: the app reads the same
// ICU messages, and imports nothing from apps/web (its lint rule).
//
//   pnpm mobile:messages           write apps/mobile-expo/src/i18n/messages/web.{en,nl}.json
//   pnpm mobile:messages --check   fail when those files differ from what this script would write (CI)
//
// Which namespaces: apps/mobile-expo/src/i18n/web-namespaces.json, one name per line. Words only the app needs live
// in the app's own files (src/i18n/messages/mobile/), never here.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "apps", "web", "messages");
const APP = join(ROOT, "apps", "mobile-expo", "src", "i18n");
const LOCALES = ["en", "nl"];

const check = process.argv.includes("--check");
const namespaces = JSON.parse(readFileSync(join(APP, "web-namespaces.json"), "utf8"));
if (!Array.isArray(namespaces) || namespaces.some((n) => typeof n !== "string"))
  throw new Error("web-namespaces.json must be an array of namespace names");

const stale = [];
for (const locale of LOCALES) {
  const web = JSON.parse(readFileSync(join(WEB, `${locale}.json`), "utf8"));
  const picked = {};
  for (const name of [...namespaces].sort()) {
    if (!(name in web))
      throw new Error(`apps/web/messages/${locale}.json has no namespace "${name}"`);
    picked[name] = web[name];
  }
  // The same layout Prettier gives a JSON file, so the copy passes format:check as it is written.
  const text = `${JSON.stringify(picked, null, 2)}\n`;
  const target = join(APP, "messages", `web.${locale}.json`);
  let current = null;
  try {
    current = readFileSync(target, "utf8").replace(/\r\n/g, "\n");
  } catch {
    current = null;
  }
  if (current === text) continue;
  if (check) stale.push(relative(ROOT, target));
  else writeFileSync(target, text);
}

if (stale.length > 0) {
  console.error(
    `The app's copy of the web's messages is out of date: ${stale.join(", ")}.\nRun pnpm mobile:messages and commit the result.`,
  );
  process.exit(1);
}
console.log(check ? "The app's copy of the web's messages is up to date." : "Copied.");
