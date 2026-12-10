import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseKeyring } from "@cellr/domain";
import { acksWithoutRecords, assess } from "../src/assess";

const keyring = parseKeyring(`k1:${randomBytes(32).toString("base64")}`);
const now = new Date("2026-12-10T12:00:00Z");

describe("assess", () => {
  it("an empty ledger without a seal: refused without the old database, which alone can vouch for it", () => {
    expect(
      assess({ keyring, objects: [], now, restorePoint: now, withOldDb: false }).refusals,
    ).toMatchObject({
      no_seal: 1,
    });
    expect(
      assess({ keyring, objects: [], now, restorePoint: now, withOldDb: true }).refusals.no_seal,
    ).toBeUndefined();
  });

  it("an ack the ledger has no record for is counted, before the horizon it is not", () => {
    const acks = [
      { actionId: "00000000-0000-4000-8000-000000000001", phase: "commit", day: "2026-12-09" },
      { actionId: "00000000-0000-4000-8000-000000000002", phase: "commit", day: "2026-10-01" },
    ];
    expect(acksWithoutRecords(acks, [], "2026-11-01")).toBe(1);
    expect(
      acksWithoutRecords(
        acks,
        [
          {
            key: "v1/2026-12-09/00000000-0000-4000-8000-000000000001.commit",
            etag: "e",
            versions: 1,
            deleteMarkers: 0,
            body: "",
          },
        ],
        "2026-11-01",
      ),
    ).toBe(0);
  });
});
