// `pnpm build:check <profile>`: is everything there for a build with that profile of eas.json? Nothing is built,
// uploaded or signed in to, and no value is printed. Run it with the variables of the EAS environment, before a build
// is spent on finding out (docs/mobile/FIRST-BUILD.md):
//   npx eas-cli env:exec preview "pnpm build:check preview"
import { readFileSync } from "node:fs";
import { VARIANTS, buildProblems } from "../src/config/build-check.ts";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const profile = process.argv[2];
if (!profile || !Object.hasOwn(VARIANTS, profile)) {
  console.error(`Which build? pnpm build:check ${Object.keys(VARIANTS).join(" | ")}`);
  process.exit(2);
}
const eas = json("../eas.json");
// As EAS puts them together: the environment's variables, and the profile's own over them.
const env = { ...process.env, ...eas.build[profile].env };
const problems = buildProblems({
  env,
  identity: json("../src/config/app-name.json"),
  stage: "complete",
});
if (problems.length > 0) {
  console.error(`Not ready for a ${profile} build:\n${problems.map((p) => `- ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(`Ready for a ${profile} build. The build itself still needs the owner's approval.`);
