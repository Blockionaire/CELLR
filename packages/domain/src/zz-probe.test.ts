import { it } from "vitest";
import { checkFields } from "./field-checks";
import { grapeNamed } from "./grapes";
import { APPELLATION_RULES, REGION_RULES } from "./pairing-engine/knowledge/index";
it("probe", () => {
  let n = 0; const out: string[] = [];
  for (const r of [...APPELLATION_RULES, ...REGION_RULES]) for (const name of r.names) {
    if (!r.country) continue;
    const grapes = r.keys.filter((k) => grapeNamed(k)).join(", ");
    for (const field of r.kind === "region" ? ["region"] : ["appellation", "region"]) {
      n++;
      const c = checkFields({ producer: "Domaine X", name: "Cuvée", type: r.type ?? "red", countryCode: r.country, region: "", appellation: "", grapes, [field]: name, year: 2019 } as never);
      if (c.length) out.push(`${field} ${name} ${r.country} ${r.type} [${grapes}] ${c.map((x) => `${x.field}:${x.kind}:${JSON.stringify("use" in x ? x.use : "issue" in x ? x.issue : "")}`).join(";")}`);
    }
  }
  throw new Error(`${n} ${out.length}\n${out.join("\n")}`);
}, 60000);
