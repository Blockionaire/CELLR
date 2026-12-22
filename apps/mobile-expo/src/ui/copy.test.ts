import type { AddBottlesResult } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { SignInError } from "../auth/auth-errors";
import { WipeIncompleteError, WipeStillRunningError } from "../auth/session";
import type { ScanDraft } from "../scan/store";
import {
  LAST_ACCOUNT_MAY_REMAIN_MESSAGE,
  leaveLabel,
  savedMessage,
  savedWine,
  signInMessage,
  unreadMessage,
  WIPE_INCOMPLETE_MESSAGE,
  WIPE_STILL_RUNNING_MESSAGE,
} from "./copy";

const saved = (extra: Partial<AddBottlesResult> = {}) =>
  ({ bottleIds: ["b"], placed: 0, unplaced: 1, ...extra }) as AddBottlesResult;

describe("the scanner's wording", () => {
  it("says whether the retry found the bottle already added", () => {
    expect(savedMessage(saved())).toBe("Saved.");
    expect(savedMessage(saved({ replayed: true }))).toMatch(/added no second bottle/);
    expect(savedMessage(saved({ replayed: true, replayedDifferent: true }))).toMatch(
      /already been added, as shown here/,
    );
  });

  it("shows the wine and year the server saved, which after a replay are the first add's", () => {
    const first = saved({
      wine: {
        id: "w1",
        producer: "Domaine Fictif",
        name: "Cuvée Exemple",
        type: "red",
        countryCode: null,
        region: null,
      },
      year: 2019,
      replayed: true,
      replayedDifferent: true,
    });
    expect(savedWine(first)).toBe("Domaine Fictif · Cuvée Exemple · 2019");
    expect(savedWine({ ...first, year: null })).toBe("Domaine Fictif · Cuvée Exemple · NV");
  });

  it("words every reason a label was not read", () => {
    for (const reason of ["ai-off", "ai-down", "limit", "budget", "not-a-label", null] as const)
      expect(unreadMessage(reason)).toMatch(/\.$/);
  });
});

describe("the scanner's way out", () => {
  const draft = { busy: null, saved: null, attempts: 0 } as const;
  it("never says Cancel while a save is under way: it goes on, and the scan is kept", () => {
    expect(leaveLabel({ ...draft, busy: "saving", attempts: 1 })).toBe("Leave (saving continues)");
    expect(leaveLabel({ ...draft, attempts: 1 })).toBe("Leave (the scan is kept)");
  });
  it("is Cancel before any save, and Done once saved", () => {
    expect(leaveLabel(null)).toBe("Cancel");
    expect(leaveLabel({ ...draft, busy: "reading" })).toBe("Cancel");
    expect(
      leaveLabel({ ...draft, attempts: 1, saved: {} as NonNullable<ScanDraft["saved"]> }),
    ).toBe("Done");
  });
});

describe("the sign-in screen's wording", () => {
  it("says a sign-out is still clearing the device, and that trying again works", () => {
    expect(signInMessage(new WipeStillRunningError())).toBe(WIPE_STILL_RUNNING_MESSAGE);
    expect(WIPE_STILL_RUNNING_MESSAGE).toMatch(/Try again/);
  });

  it("says why nobody can sign in while the previous session is not fully removed", () => {
    expect(signInMessage(new WipeIncompleteError([]))).toBe(WIPE_INCOMPLETE_MESSAGE);
    expect(WIPE_INCOMPLETE_MESSAGE).toMatch(/Try again/);
  });

  it("never advises a restart when a restart could open the last account again", () => {
    for (const error of [new WipeIncompleteError([], false), new WipeStillRunningError(false)]) {
      expect(signInMessage(error)).toBe(LAST_ACCOUNT_MAY_REMAIN_MESSAGE);
      expect(signInMessage(error)).not.toMatch(/restart the app/i);
    }
    expect(LAST_ACCOUNT_MAY_REMAIN_MESSAGE).toMatch(/may still be on this iPhone/);
    expect(LAST_ACCOUNT_MAY_REMAIN_MESSAGE).toMatch(/anyone else/);
  });

  it("keeps the restart advice where a restart is safe", () => {
    expect(signInMessage(new WipeStillRunningError(true))).toMatch(/restart the app/);
    expect(signInMessage(new WipeIncompleteError([], true))).toMatch(/restart the app/);
  });

  it("keeps the mapped sentences for everything else", () => {
    expect(signInMessage(new SignInError("NETWORK"))).toMatch(/offline/);
    expect(signInMessage(new Error("anything else"))).toBe(
      signInMessage(new SignInError("INTERNAL")),
    );
  });
});
