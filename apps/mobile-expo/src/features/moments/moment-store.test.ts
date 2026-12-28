import { afterEach, describe, expect, it, vi } from "vitest";
import {
  endMoment,
  leaveMoment,
  onMoment,
  playingNow,
  playOpenMoment,
  resetMoments,
  type OpenMomentSpec,
} from "./moment-store";
import { SHORT_WITHIN_MS } from "./open-moment-model";

const spec = (more: Partial<OpenMomentSpec> = {}): OpenMomentSpec => ({
  type: "red",
  name: "Domaine Test Pinot 2020",
  count: 1,
  label: null,
  files: { add: () => undefined, forget: () => Promise.resolve() },
  portrait: null as unknown as OpenMomentSpec["portrait"],
  rating: true,
  reduced: false,
  onLeave: vi.fn(),
  ...more,
});

afterEach(() => resetMoments());

describe("a moment", () => {
  it("plays once asked, and is gone when it ends", () => {
    const told = vi.fn();
    const off = onMoment(told);
    const one = spec();
    playOpenMoment(one, 1_000);
    expect(playingNow()?.spec).toBe(one);
    expect(told).toHaveBeenCalledTimes(1);
    endMoment(playingNow()!.id);
    expect(playingNow()).toBeNull();
    expect(told).toHaveBeenCalledTimes(2);
    off();
  });

  it("tells its page exactly once, however it ends", () => {
    const one = spec();
    playOpenMoment(one, 1_000);
    const { id } = playingNow()!;
    leaveMoment(id, true);
    leaveMoment(id, true);
    endMoment(id);
    endMoment(id);
    expect(one.onLeave).toHaveBeenCalledTimes(1);
    expect(one.onLeave).toHaveBeenCalledWith({ rating: true });
  });

  it("tells its page when it is gone without having left (it was ended at once)", () => {
    const one = spec();
    playOpenMoment(one, 1_000);
    endMoment(playingNow()!.id);
    expect(one.onLeave).toHaveBeenCalledTimes(1);
    expect(one.onLeave).toHaveBeenCalledWith({ rating: false });
  });

  it("is put aside by a newer one, whose page is not told for it", () => {
    const first = spec();
    const second = spec();
    playOpenMoment(first, 1_000);
    const old = playingNow()!.id;
    playOpenMoment(second, 2_000);
    expect(first.onLeave).toHaveBeenCalledTimes(1);
    expect(first.onLeave).toHaveBeenCalledWith({ rating: false });
    // the old one's own end, coming late, changes nothing
    leaveMoment(old, true);
    endMoment(old);
    expect(first.onLeave).toHaveBeenCalledTimes(1);
    expect(second.onLeave).not.toHaveBeenCalled();
    expect(playingNow()?.spec).toBe(second);
  });

  it("is the short one for a bottle soon after, the full one later, and still under Reduce Motion", () => {
    playOpenMoment(spec(), 0);
    expect(playingNow()?.kind).toBe("full");
    playOpenMoment(spec(), 60_000);
    expect(playingNow()?.kind).toBe("short");
    playOpenMoment(spec(), 60_000 + SHORT_WITHIN_MS);
    expect(playingNow()?.kind).toBe("full");
    playOpenMoment(spec({ reduced: true }), 60_000 + SHORT_WITHIN_MS + 1_000);
    expect(playingNow()?.kind).toBe("still");
  });
});
