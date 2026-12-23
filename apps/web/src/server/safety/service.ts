import "server-only";
import { type BlocksView, type ContentReport, DomainError } from "@cellr/domain";
import type { SafetyRepository } from "./repository";

const NOT_READY = "Blocking and reporting need one more database step before they work.";

/** Blocking a person and reporting what they wrote (docs/SOCIAL-SAFETY.md). The other person is never told. */
export function createSafetyService(repo: SafetyRepository) {
  return {
    async blocks(): Promise<BlocksView> {
      const people = await repo.blocked();
      return people === "missing" ? { ready: false, people: [] } : { ready: true, people };
    },
    async block(userId: string): Promise<{ ok: true }> {
      const done = await repo.block(userId);
      if (done === "missing") throw new DomainError("INTERNAL", NOT_READY);
      if (!done) throw new DomainError("NOT_FOUND");
      return { ok: true };
    },
    /** Lifts my block, if there is one. A friendship does not come back by itself. */
    async unblock(userId: string): Promise<{ ok: true }> {
      if ((await repo.unblock(userId)) === "missing") throw new DomainError("INTERNAL", NOT_READY);
      return { ok: true };
    },
    async report(report: ContentReport): Promise<{ ok: true }> {
      const done = await repo.report(report);
      if (done === "missing") throw new DomainError("INTERNAL", NOT_READY);
      if (!done) throw new DomainError("NOT_FOUND", "There is nothing there to report (any more).");
      return { ok: true };
    },
  };
}

export type SafetyService = ReturnType<typeof createSafetyService>;
