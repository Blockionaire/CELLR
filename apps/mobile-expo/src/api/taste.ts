import {
  SaveTastePreferencesSchema,
  type SaveTastePreferences,
  type TasteProfileView,
} from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * MY TASTE PROFILE: worked out by the server from the person's own tastings in the active household, with what they
 * said about their taste. Neither route asks an AI anything.
 */

/** `GET /taste-profile`. */
export const fetchTasteProfile = (
  api: ApiClient,
  signal?: AbortSignal,
): Promise<TasteProfileView> =>
  api.get<TasteProfileView>("/taste-profile", signal ? { signal } : undefined);

/**
 * `PUT /taste-profile/preferences`: every answer at once (null: not said), so the same request twice says the same.
 * Answers the whole profile.
 */
export const saveTastePreferences = async (
  api: ApiClient,
  preferences: SaveTastePreferences,
): Promise<TasteProfileView> =>
  api.put<TasteProfileView>(
    "/taste-profile/preferences",
    SaveTastePreferencesSchema.parse(preferences),
  );
