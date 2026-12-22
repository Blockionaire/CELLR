import type { PinStatus } from "@cellr/domain";
import type { ApiClient } from "../../api/client";

/**
 * The PIN of the signed-in person, through the API with the bearer token (`/api/v1/me/pin`, `authed`): whether one is
 * set, setting or changing it, and switching it off. The server keeps only a hash of it; the app keeps nothing.
 */
export const fetchPinStatus = (api: ApiClient, signal?: AbortSignal): Promise<PinStatus> =>
  api.get<PinStatus>("/me/pin", signal ? { signal } : {});

/** Sets or changes the PIN. The server checks it again (`SetPinSchema`) and resets the count of wrong tries. */
export const savePin = (api: ApiClient, pin: string): Promise<PinStatus> =>
  api.put<PinStatus>("/me/pin", { pin });

/** Switches the PIN off: signing in is by e-mailed code again. */
export const removePin = (api: ApiClient): Promise<PinStatus> => api.delete<PinStatus>("/me/pin");
