import type { PinStatus } from "@cellr/domain";
import type { ApiClient } from "../../api/client";

/**
 * The PIN of the signed-in person, through the API with the bearer token (`/api/v1/me/pin`, `authed`): whether one is
 * set, setting or changing it, and switching it off. The server keeps only a hash of it; the app keeps nothing.
 */
export const fetchPinStatus = (api: ApiClient, signal?: AbortSignal): Promise<PinStatus> =>
  api.get<PinStatus>("/me/pin", signal ? { signal } : {});

/**
 * Sets or changes the PIN. The server checks it again (`SetPinSchema`) and resets the count of wrong tries. Without a
 * recent e-mail code for this session it answers 403 REAUTH_REQUIRED and changes nothing (contract §3.1.2).
 */
export const savePin = (api: ApiClient, pin: string): Promise<PinStatus> =>
  api.put<PinStatus>("/me/pin", { pin });

/** Switches the PIN off: signing in is by e-mailed code again. */
export const removePin = (api: ApiClient): Promise<PinStatus> => api.delete<PinStatus>("/me/pin");

/**
 * E-mails the signed-in person a code, to confirm it is them before the PIN is set or changed (3 per 15 minutes), with
 * the robot check's token if there is one (auth/robot-check.ts).
 */
export const sendStepUpCode = (api: ApiClient, captchaToken?: string): Promise<{ ok: true }> =>
  api.post<{ ok: true }>("/me/pin/code", captchaToken ? { captchaToken } : {});

/** Checks that code: this session may then set or change the PIN for 10 minutes (`confirmed: true`). */
export const confirmStepUpCode = (api: ApiClient, code: string): Promise<PinStatus> =>
  api.post<PinStatus>("/me/pin/confirm", { code });
