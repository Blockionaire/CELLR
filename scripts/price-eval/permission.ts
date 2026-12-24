import { APPROVED_USD_MICRO } from "./ledger";
import type { Phase } from "./versions";

export type Permission =
  { ok: true; phase: Phase; maxMicro: number; key: string } | { ok: false; why: string };

/** Whether the paid step may start: the phase, the owner's yes, a ceiling and a key, each given on purpose. */
export function permission(given: {
  phase: string | undefined;
  ownerApproved: boolean;
  maxUsd: string | undefined;
  /** The key file lies inside this repository, which is public. */
  keyInRepository: boolean;
  /** What the key file holds. Never shown. */
  key: string | null;
}): Permission {
  const no = (why: string): Permission => ({ ok: false, why });
  if (given.phase !== "old" && given.phase !== "new") return no("Say --phase old or --phase new.");
  if (!given.ownerApproved)
    return no("This costs money: it needs --owner-approved, after the owner said yes to this run.");
  const maxMicro = Math.round(Number(given.maxUsd ?? Number.NaN) * 1e6);
  if (!(maxMicro > 0 && maxMicro <= APPROVED_USD_MICRO))
    return no(
      `Say --max-usd: above 0 and at most ${APPROVED_USD_MICRO / 1e6}, for all runs together.`,
    );
  const key = given.key?.trim();
  if (!key) return no("Name a file with the staging project's key: --key-file <file>.");
  if (given.keyInRepository) return no("Keep the key file outside this repository.");
  return { ok: true, phase: given.phase, maxMicro, key };
}
