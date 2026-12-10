import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildSeal,
  parseKeyring,
  recordKey,
  sealKey,
  serializeRecord,
  signRecord,
  subjectOf,
  type StoredObject,
  type UnsignedRecord,
} from "@cellr/domain";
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

  it("judges authorizations as of the restore's day: one an outage left unconfirmed for days is held", () => {
    // review run 14 (minor): an authorization from 12-03 with nothing newer in the ledger, assessed on 12-10
    const key = keyring.keys.get(keyring.active)!;
    const id = "00000000-0000-4000-8000-0000000000a1";
    const day = "2026-12-03";
    const base = { v: 1, kid: key.kid, id, day } as const;
    const recs = [
      signRecord(key, {
        ...base,
        phase: "intent",
        kind: "account",
        subject: subjectOf(key, "account", ["00000000-0000-4000-8000-0000000000b1"]),
        origin: "app",
      } as UnsignedRecord),
      signRecord(key, {
        ...base,
        phase: "authorization",
        auth: "user_confirmed",
        exp: "2026-12-04",
      }),
    ];
    const objects: StoredObject[] = recs.map((r) => ({
      key: recordKey(r),
      etag: "e",
      versions: 1,
      deleteMarkers: 0,
      body: serializeRecord(r),
    }));
    const seal = buildSeal(
      key,
      day,
      objects.map((o) => ({ key: o.key, etag: o.etag })),
      null,
    );
    objects.push({
      key: sealKey(day),
      etag: "s",
      versions: 1,
      deleteMarkers: 0,
      body: JSON.stringify(seal),
    });
    const a = assess({ keyring, objects, now, restorePoint: now, withOldDb: true });
    expect(a.actions.find((x) => x.id === id)).toMatchObject({
      state: "hold",
      reason: "expired_unconfirmed",
    });
    expect(a.refusals.held_actions).toBe(1);
  });
});
