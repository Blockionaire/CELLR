/**
 * WHETHER SHARP REACHES THE TWO ADMIN FUNCTIONS THAT USE IT (server/bottle-library/small.ts). After `pnpm build`, on Linux
 * as on Vercel: copies exactly the files Next lists for each function (its .nft.json, links as links) to an empty
 * folder outside the repository, and there makes a WebP with the name the function's own code asks for. sharp's binary
 * and libvips are packages of their own that only Next's file tracing can find; without one of them the admin's upload
 * would still succeed and only the small version would be missing, so nobody would notice.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../../..");
const app = path.join(root, "apps/web/.next/server/app");
const ROUTES = ["admin/bottle-photos/small-pictures", "admin/wines/[id]/art"];
const listed = (trace) =>
  JSON.parse(readFileSync(trace, "utf8")).files.map((file) =>
    path.resolve(path.dirname(trace), file),
  );

const PROBE = `
const { default: sharp } = await import(process.argv[2]);
const picture = { create: { width: 60, height: 180, channels: 4, background: "#7a1f2b80" } };
const made = await sharp(picture).resize({ height: 90 }).webp().toBuffer({ resolveWithObject: true });
if (made.info.format !== "webp" || made.info.height !== 90) throw new Error("not the picture that was asked for");
console.log(process.platform + "-" + process.arch + ", libvips " + sharp.versions.vips);
`;

for (const route of ROUTES) {
  const trace = path.join(app, route, "route.js.nft.json");
  const files = [...new Set([...listed(trace), path.join(app, route, "route.js")])];
  const sharps = files.filter((file) => /[\\/](sharp|@img)[\\/@+-]|sharp-/.test(file));
  console.log(`${route}: ${files.length} files, ${sharps.length} of sharp`);
  const names = new Set(
    files
      .filter((file) => file.includes(`${path.sep}.next${path.sep}`) && /\.m?js$/.test(file))
      .flatMap((file) =>
        [...readFileSync(file, "utf8").matchAll(/["'](sharp(?:-[0-9a-f]{6,})?)["']/g)].map(
          ([, name]) => name,
        ),
      ),
  );
  if (names.size === 0) throw new Error(`${route}: its code asks for no sharp`);
  const folder = mkdtempSync(path.join(tmpdir(), "cellr-function-"));
  try {
    for (const file of files) {
      const to = path.join(folder, path.relative(root, file));
      if (existsSync(to) || !existsSync(file)) continue;
      mkdirSync(path.dirname(to), { recursive: true });
      const at = lstatSync(file);
      if (at.isSymbolicLink()) symlinkSync(readlinkSync(file), to);
      else if (at.isFile()) copyFileSync(file, to);
    }
    const probe = path.join(folder, "apps/web/.next/server/chunks/sharp-probe.mjs");
    mkdirSync(path.dirname(probe), { recursive: true });
    writeFileSync(probe, PROBE);
    for (const name of names)
      console.log(
        `  ${name}: ${execFileSync(process.execPath, [probe, name], { cwd: folder, encoding: "utf8" }).trim()}`,
      );
  } catch (error) {
    console.error(sharps.map((file) => `  ${path.relative(root, file)}`).join("\n"));
    throw error;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** For the reader: which other functions carry it. */
const others = readdirSync(app, { recursive: true })
  .map(String)
  .filter((file) => file.endsWith(".nft.json"))
  .filter((file) => !ROUTES.some((route) => path.dirname(file) === path.normalize(route)))
  .filter((file) => listed(path.join(app, file)).some((one) => /@img[\\/+]sharp-/.test(one)));
console.log(`other functions with sharp's binary: ${others.length ? others.join(", ") : "none"}`);
