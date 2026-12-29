import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import nl from "../../messages/nl.json";
import {
  FRAME_MESSAGES,
  pickMessages,
  SHARED_BUDGET,
  SHARED_MESSAGES,
  SPARE_LIMIT,
} from "./client-messages";
import { mergeMessages } from "./merge-messages";

/**
 * Holds the rule of `client-messages.ts` against the code itself: every translation a client component uses is
 * handed to the browser by a layer above it (the frame, the signed-in app, its page), and nothing is handed over
 * that no client component under that layer uses. It reads imports and `useTranslations` calls, the way the
 * architecture register's tests read the code:
 *
 *  - a module is client code when it starts with "use client", or is imported (however deep) by one that does;
 *  - a page's client code is what its server components reach across a "use client" line;
 *  - the frame is every layout, template, loading, error and not-found file of `app/`;
 *  - `useTranslations("ns")` needs the namespace, or only the paths it reads when every use is `t("literal")`;
 *  - `useTranslations()` needs the paths of its literal keys, the namespace of a key that is put together, and
 *    "errors" when it feeds `errorMessage`, `checkMessage` or `limitMessage`.
 *
 * What it cannot read it does not guess: such a call fails the test until the call is written plainly.
 */
const SRC = path.resolve(__dirname, "..");
const APP = path.join(SRC, "app");

const files = new Map<string, string>();
(function walk(dir: string) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec|d)\.tsx?$/.test(entry.name))
      files.set(full, fs.readFileSync(full, "utf8"));
  }
})(SRC);

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/")
    ? path.join(SRC, spec.slice(2))
    : spec.startsWith(".")
      ? path.resolve(path.dirname(from), spec)
      : null;
  if (!base) return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ])
    if (files.has(candidate)) return candidate;
  return null;
}

/** What a module imports at run time (a type-only import brings no code along). */
const IMPORT =
  /(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
const imports = new Map<string, string[]>();
for (const [file, text] of files) {
  const deps: string[] = [];
  for (const m of text.matchAll(IMPORT)) {
    if (m[1]) continue;
    const target = resolve(file, (m[2] ?? m[3])!);
    if (target) deps.push(target);
  }
  imports.set(file, deps);
}

const isClient = (file: string) =>
  /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use client["']/.test(files.get(file)!);

/** Everything `starts` import, however deep. */
function closure(starts: Iterable<string>): Set<string> {
  const seen = new Set<string>();
  const todo = [...starts];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    todo.push(...imports.get(file)!);
  }
  return seen;
}

/** The client code an entry of `app/` brings to the browser: from its "use client" lines down. */
function clientCodeOf(entry: string): Set<string> {
  const seen = new Set<string>();
  const boundaries: string[] = [];
  const todo = [entry];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (isClient(file)) boundaries.push(file);
    else todo.push(...imports.get(file)!);
  }
  return closure(boundaries);
}

/**
 * Functions that take the root translator and read only "errors" with it: `errorMessage` and `checkMessage`
 * (lib/api.ts), `checkWineFields`, which hands it to `checkMessage` (features/cellar/new-wine-form.tsx), and
 * `limitMessage` (lib/limit-message.ts), whose keys are typed to "errors.limit".
 */
const TO_ERRORS = ["errorMessage", "checkMessage", "checkWineFields", "limitMessage"];

const rel = (file: string) => path.relative(SRC, file);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The paths of the catalogue a module reads in the browser, and the calls that could not be read. */
function usage(file: string): { needs: Set<string>; unreadable: string[] } {
  const text = files.get(file)!;
  const needs = new Set<string>();
  const unreadable: string[] = [];
  const calls = [...text.matchAll(/useTranslations\(/g)].length;
  let read = 0;

  // useTranslations("common")("loading"): one sentence, read on the spot
  for (const m of text.matchAll(
    /useTranslations\(\s*["']([\w.]+)["']\s*\)\(\s*["']([\w.]+)["']/g,
  )) {
    needs.add(`${m[1]}.${m[2]}`);
    read++;
  }

  const declared = [
    ...text.matchAll(/(?:const|let)\s+(\w+)\s*=\s*useTranslations\(\s*(?:["']([\w.]+)["'])?\s*\)/g),
  ];
  read += declared.length;
  /** Every translator of this name in the module (one per component, say) reads the same namespace. */
  const alwaysOf = (name: string, namespace: string) =>
    declared.every((d) => d[1] !== name || d[2] === namespace);

  for (const [, name, namespace] of declared) {
    const uses = [
      // (a hyphen beside it makes it a part of a class name: "border-t")
      ...text.matchAll(new RegExp(`(?<![\\w.$-])${escape(name!)}(?![\\w$-])(?!\\s*=[^=>])`, "g")),
    ];
    // every use that is a call with a literal key: t("key"), t.rich("key", …), t.has("key")
    const literal = [
      ...text.matchAll(
        new RegExp(
          `(?<![\\w.$])${escape(name!)}(?:\\.(?:rich|markup|raw|has))?\\(\\s*["']([\\w.]+)["']`,
          "g",
        ),
      ),
    ];
    if (namespace) {
      // nothing but literal keys under this name, all of this namespace: only those paths are needed
      if (alwaysOf(name!, namespace) && literal.length === uses.length)
        for (const key of literal) needs.add(`${namespace}.${key[1]}`);
      else needs.add(namespace);
      continue;
    }
    // the root translator: its keys carry their namespace
    const id = `(?<![\\w.$])${escape(name!)}(?![\\w$])`;
    for (const key of literal) {
      // the whole path when the key stands there complete; its namespace when more is put behind it
      const complete = /^\s*[,)]/.test(text.slice(key.index + key[0].length));
      needs.add(complete ? key[1]! : key[1]!.split(".")[0]!);
    }
    const template = [...text.matchAll(new RegExp(`${id}\\(\\s*\`(\\w+)\\.`, "g"))];
    for (const key of template) needs.add(key[1]!);
    // …or it is handed to the two functions that turn an error into a sentence of "errors"
    const toErrors = [
      new RegExp(`\\(\\s*(\\w+)\\s*\\)\\s*=>\\s*${id}\\(\\s*\\1\\s*\\)`, "g"),
      new RegExp(`\\b(?:${TO_ERRORS.join("|")})\\([^;{}]*?,\\s*${id}\\s*[,)]`, "g"),
      // a function that takes such a translator, by its type
      new RegExp(`${id}\\s*:\\s*Parameters<typeof checkMessage>\\[1\\]`, "g"),
    ];
    let rest = text;
    for (const form of toErrors)
      rest = rest.replace(form, () => {
        needs.add("errors");
        return "";
      });
    // what is left must be literal keys, the declaration and lists of dependencies
    rest = rest
      .replace(new RegExp(`${id}(?:\\.(?:rich|markup|raw|has))?\\(\\s*["'\`]\\w+\\.`, "g"), "")
      .replace(new RegExp(`(?:const|let)\\s+${escape(name!)}\\s*=`, "g"), "")
      .replace(/\[[\w\s,.?]*\]/g, "");
    if (new RegExp(id).test(rest))
      unreadable.push(
        `${rel(file)}: a use of the root translator \`${name}\` that is not a literal key`,
      );
  }

  if (read < calls) unreadable.push(`${rel(file)}: a useTranslations call that is not read`);
  // only the layer itself may take the messages as a whole: it hands them on, it does not read them
  if (/\buseMessages\(/.test(text) && rel(file) !== path.join("i18n", "add-messages.tsx"))
    unreadable.push(`${rel(file)}: useMessages takes whatever happens to be handed over`);
  return { needs, unreadable };
}

function needsOf(entries: string[]) {
  const needs = new Set<string>();
  const unreadable: string[] = [];
  const modules = new Set<string>();
  for (const entry of entries) for (const file of clientCodeOf(entry)) modules.add(file);
  for (const file of modules) {
    const u = usage(file);
    for (const n of u.needs) needs.add(n);
    unreadable.push(...u.unreadable);
  }
  return { needs, unreadable };
}

/** `entry` hands over `need`: itself, or a shorter path that holds it. */
const covers = (entry: string, need: string) => need === entry || need.startsWith(`${entry}.`);
/** `entry` is used by `need`: the same, or a part of the other. */
const touches = (entry: string, need: string) => covers(entry, need) || covers(need, entry);

const has = (messages: unknown, entry: string) =>
  entry
    .split(".")
    .reduce<unknown>(
      (at, part) =>
        at && typeof at === "object" ? (at as Record<string, unknown>)[part] : undefined,
      messages,
    ) !== undefined;

const special = /^(layout|template|loading|error|not-found|global-error|default)\.tsx$/;
const frameFiles = [...files.keys()].filter(
  (f) => f.startsWith(APP) && special.test(path.basename(f)),
);
const pages = [...files.keys()]
  .filter((f) => f.startsWith(APP) && path.basename(f) === "page.tsx")
  .sort();

/** What a page names in its `<ClientMessages namespaces={[…]}>`; nothing when it has no such element. */
function listedBy(page: string): string[] {
  return [...files.get(page)!.matchAll(/<ClientMessages\s+namespaces=\{\[([^\]]*)\]\}/g)].flatMap(
    (m) => [...m[1]!.matchAll(/["']([\w.]+)["']/g)].map((s) => s[1]!),
  );
}

const inApp = (file: string) => rel(file).startsWith(path.join("app", "(app)") + path.sep);
/** What the layers above a page's own list hand over. */
const aboveOf = (page: string) =>
  inApp(page) ? [...FRAME_MESSAGES, ...SHARED_MESSAGES] : [...FRAME_MESSAGES];

/** The files of the layers themselves, which name their own elements in their comments. */
const isLayerFile = (file: string) => path.dirname(file) === __dirname;

const bytes = (messages: unknown) => Buffer.byteLength(JSON.stringify(messages));

/**
 * The whole namespaces in `listed` that bring more than `SPARE_LIMIT` bytes nobody reads: the reader uses single
 * paths of them only, so those paths can be named instead.
 */
function wasteful(listed: readonly string[], above: readonly string[], needs: Set<string>) {
  return listed.filter((entry) => {
    if (entry.includes(".") || needs.has(entry)) return false;
    const read = [...needs, ...above].filter((n) => n.startsWith(`${entry}.`));
    return bytes(pickMessages(en, [entry])) - bytes(pickMessages(en, read)) > SPARE_LIMIT;
  });
}

describe("the translations that go to the browser", () => {
  const frame = needsOf(frameFiles);
  const home = path.join(APP, "(app)", "page.tsx");
  const wine = path.join(APP, "(app)", "cellar", "[vintageId]", "page.tsx");

  if (process.env.SHOW_NEEDS) {
    console.log("FRAME", JSON.stringify([...frame.needs].sort()));
    for (const p of pages)
      console.log("PAGE", rel(p), JSON.stringify([...needsOf([p]).needs].sort()));
  }

  it("every translation call in client code can be read by this test", () => {
    const all = needsOf([...frameFiles, ...pages]);
    expect(all.unreadable).toEqual([]);
  });

  it("the frame hands over what the layouts, loading states and error pages use, and nothing else", () => {
    const missing = [...frame.needs]
      .filter((n) => !FRAME_MESSAGES.some((e) => covers(e, n)))
      .sort();
    expect(missing, "used by the frame: add to FRAME_MESSAGES").toEqual([]);
    const unused = FRAME_MESSAGES.filter((e) => ![...frame.needs].some((n) => touches(e, n)));
    expect(unused, "in FRAME_MESSAGES but used by nothing in the frame").toEqual([]);
    expect(wasteful(FRAME_MESSAGES, [], frame.needs), "name the paths instead").toEqual([]);
  });

  it("the shared layer hands over what Home and the page of a wine use, and nothing else", () => {
    expect(listedBy(home), "Home's translations are the shared layer's").toEqual([]);
    expect(listedBy(wine), "a wine's are too, but for the merge sheet's own").toEqual(["merge"]);
    const { needs } = needsOf([home, wine]);
    const unused = SHARED_MESSAGES.filter((e) => ![...needs].some((n) => touches(e, n)));
    expect(unused, "in SHARED_MESSAGES, used by neither Home nor the page of a wine").toEqual([]);
    const twice = SHARED_MESSAGES.filter((e) => FRAME_MESSAGES.some((f) => covers(f, e)));
    expect(twice, "the frame already hands this over").toEqual([]);
    expect(wasteful(SHARED_MESSAGES, FRAME_MESSAGES, needs), "name the paths instead").toEqual([]);
  });

  it("the frame and the shared layer stay within their budget, in both languages", () => {
    for (const catalogue of [en, nl])
      expect(
        bytes(pickMessages(catalogue, [...FRAME_MESSAGES, ...SHARED_MESSAGES])),
      ).toBeLessThanOrEqual(SHARED_BUDGET);
  });

  it.each(pages.map((p) => [rel(p), p] as const))(
    "%s: its client components find what they use, and its own list holds nothing else",
    (_, page) => {
      const listed = listedBy(page);
      const above = aboveOf(page);
      const { needs } = needsOf([page]);
      const given = [...above, ...listed];
      const missing = [...needs].filter((n) => !given.some((e) => covers(e, n))).sort();
      expect(
        missing,
        "used by a client component of this page: name it in the page's <ClientMessages>",
      ).toEqual([]);
      const unused = listed.filter((e) => ![...needs].some((n) => touches(e, n)));
      expect(unused, "handed over, used by no client component of this page").toEqual([]);
      const twice = listed.filter((e) => above.some((f) => covers(f, e)));
      expect(twice, "a layer above already hands this over").toEqual([]);
      expect(new Set(listed).size, "an entry named twice").toBe(listed.length);
      expect(wasteful(listed, above, needs), "name the paths instead").toEqual([]);
      // and the same with what the browser really holds: the layers merged as AddMessages merges them
      for (const catalogue of [en, nl]) {
        const held = mergeMessages(
          mergeMessages(
            pickMessages(catalogue, FRAME_MESSAGES),
            pickMessages(catalogue, inApp(page) ? SHARED_MESSAGES : []),
          ),
          pickMessages(catalogue, listed),
        );
        expect([...needs].filter((n) => !has(held, n))).toEqual([]);
      }
    },
  );

  it("every entry names something both catalogues have", () => {
    const entries = [...FRAME_MESSAGES, ...SHARED_MESSAGES, ...pages.flatMap(listedBy)];
    expect(entries.filter((e) => !has(en, e) || !has(nl, e))).toEqual([]);
  });

  it("the layers stand where they should, and no other provider replaces them", () => {
    expect(files.get(path.join(APP, "layout.tsx"))).toMatch(/<FrameMessages>/);
    expect(files.get(path.join(APP, "(app)", "layout.tsx"))).toMatch(
      /<ClientMessages namespaces=\{SHARED_MESSAGES\}>/,
    );
    // a provider of next-intl inside another replaces its messages: only the two files of the layers may use one
    const providers = [...files]
      .filter(([, text]) => /<NextIntlClientProvider/.test(text))
      .map(([file]) => rel(file))
      .sort();
    expect(providers).toEqual(
      ["add-messages.tsx", "client-messages-provider.tsx"].map((f) => path.join("i18n", f)),
    );
    // a list anywhere but in a page or the layout of the app is not read by this test: teach it first
    const elsewhere = [...files]
      .filter(
        ([file, text]) =>
          /<ClientMessages\s/.test(text) &&
          !isLayerFile(file) &&
          !pages.includes(file) &&
          file !== path.join(APP, "(app)", "layout.tsx"),
      )
      .map(([file]) => rel(file));
    expect(elsewhere).toEqual([]);
  });
});

describe("how the calls are read", () => {
  /** What a module with this text needs. */
  function read(text: string) {
    const file = path.join(SRC, "read-in-a-test.tsx");
    files.set(file, text);
    try {
      const { needs, unreadable } = usage(file);
      return { needs: [...needs].sort(), unreadable: unreadable.length };
    } finally {
      files.delete(file);
    }
  }

  it("two components with a translator of one namespace need the keys of both", () => {
    const text = `
      function A() { const t = useTranslations("friends"); return <p className="border-t">{t("add")}</p>; }
      function B() { const t = useTranslations("friends"); return <p>{t("view")}</p>; }`;
    expect(read(text)).toEqual({ needs: ["friends.add", "friends.view"], unreadable: 0 });
  });

  it("a key that is put together, or a second namespace under one name, needs them whole", () => {
    const one = 'const t = useTranslations("friends"); t("add");';
    for (const other of ["t(`share.${x}`);", 't(x ? "add" : "view");', "t(key);", "use(t);"])
      expect(read(`${one} ${other}`).needs).toEqual(["friends"]);
    expect(read(`${one} { const t = useTranslations("photo"); t("add"); }`).needs).toEqual([
      "friends",
      "photo",
    ]);
  });

  it("the root translator needs the path it names, and the namespace when more is put behind it", () => {
    const root = "const te = useTranslations();";
    expect(read(`${root} te("addBottle.inCellar"); te("photo.alt", { n });`).needs).toEqual([
      "addBottle.inCellar",
      "photo.alt",
    ]);
    expect(read(`${root} te("addBottle." + x); te(\`photo.\${x}\`);`).needs).toEqual([
      "addBottle",
      "photo",
    ]);
    expect(read(`${root} te(x ? "photo.alt" : "photo.add");`).unreadable).toBe(1);
  });
});

describe("pickMessages", () => {
  const all = { a: { x: "1", y: { z: "2", w: "3" } }, b: { k: "4" }, c: { q: "5" } };

  it("takes whole namespaces as they are, and single paths as a part of theirs", () => {
    const picked = pickMessages(all, ["b", "a.y.z", "nothing", "c.none"]);
    expect(picked).toEqual({ b: { k: "4" }, a: { y: { z: "2" } } });
    expect(picked.b).toBe(all.b); // the same object: sent once however often it is handed over
  });

  it("a path inside a namespace that is taken whole adds nothing, in either order", () => {
    expect(pickMessages(all, ["a.x", "a"]).a).toBe(all.a);
    expect(pickMessages(all, ["a.y", "a.y.z"])).toEqual({ a: { y: all.a.y } });
  });

  it("never writes to the catalogue", () => {
    const before = JSON.stringify(all);
    pickMessages(all, ["a.y.z", "a.y.w", "a.x", "b.k"]);
    expect(JSON.stringify(all)).toBe(before);
  });
});

describe("mergeMessages", () => {
  it("adds to what was there, part by part, and writes to neither", () => {
    const above = { a: { x: "1", y: { z: "2" } }, b: { k: "4" } };
    const extra = { a: { y: { w: "3" } }, c: { q: "5" } };
    const before = JSON.stringify([above, extra]);
    expect(mergeMessages(above, extra)).toEqual({
      a: { x: "1", y: { z: "2", w: "3" } },
      b: { k: "4" },
      c: { q: "5" },
    });
    expect(JSON.stringify([above, extra])).toBe(before);
  });

  it("keeps a namespace it does not touch as the object it was", () => {
    const above = { a: { x: "1" } };
    expect(mergeMessages(above, { b: { k: "4" } }).a).toBe(above.a);
  });
});
