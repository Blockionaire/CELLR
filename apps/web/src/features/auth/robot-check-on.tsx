"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Whether this deployment has a robot check at all (server/env.ts, `getTurnstileSiteKey`): no, unless it says so. */
const RobotCheckOn = createContext(false);

/** Around every page (the root layout). Apart from the check itself, so that no page carries that without a form. */
export function RobotCheckProvider({ on, children }: { on: boolean; children: ReactNode }) {
  return <RobotCheckOn value={on}>{children}</RobotCheckOn>;
}

export const useRobotCheckOn = (): boolean => useContext(RobotCheckOn);
