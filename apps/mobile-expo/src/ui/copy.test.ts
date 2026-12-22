import { describe, expect, it } from "vitest";
import { SignInError } from "../auth/auth-errors";
import { WipeIncompleteError, WipeStillRunningError } from "../auth/session";
import {
  LAST_ACCOUNT_MAY_REMAIN_MESSAGE,
  signInMessage,
  WIPE_INCOMPLETE_MESSAGE,
  WIPE_STILL_RUNNING_MESSAGE,
} from "./copy";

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
