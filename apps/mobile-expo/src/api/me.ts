import type { Me, UpdateProfile } from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";
import { encodeMultipart } from "./multipart";
import type { LocalPhoto, ReadFile } from "./scan";

/**
 * THE PERSON: their profile (Profile, WP8, and onboarding's name step, WP7) and their account, through the routes the
 * web's Profile and onboarding use (apps/web/src/app/api/v1/me/route.ts), with the bearer token. `GET /me` itself is read where the proof put it
 * (api/cellar.ts `fetchMe`, key `meKey`): the root layout's guards and every scope read that one answer.
 *
 * - `PATCH /me { displayName?, locale? }` answers the whole `Me` again. The same patch twice is the same profile, so a
 *   retry after a lost answer is harmless.
 * - `DELETE /me { email }` deletes the account (server/account/service.ts): the typed e-mail address must be the
 *   account's own; it is refused (409) while the person is the only owner of a household that still has other
 *   people in it; households only they were in go with them, shared ones are left. On success the server also ends
 *   this token's session. What a lost answer means is decided in features/account/delete-account.ts.
 */

/** `PATCH /api/v1/me`: a new name or language (`UpdateProfileSchema`). Answers the profile as it is now. */
export const updateProfile = (
  api: ApiClient,
  patch: UpdateProfile,
  options?: RequestOptions,
): Promise<Me> => api.patch<Me>("/me", patch, options);

/**
 * `PUT /api/v1/me/avatar { photo }`, multipart: this small square JPEG is the profile photo now, in the place of any
 * other. Answers the profile as it is now. Sent again it is the same photo again. As for a label photo, the caller
 * takes the session generation before the file is read.
 */
export async function setAvatar(
  api: ApiClient,
  photo: LocalPhoto,
  read: ReadFile,
  options: RequestOptions & { generation: number },
): Promise<Me> {
  const body = encodeMultipart([
    { name: "photo", filename: "avatar.jpg", type: "image/jpeg", bytes: await read(photo.uri) },
  ]);
  options.beforeSend?.();
  return api.putMultipart<Me>("/me/avatar", body, options);
}

/** `DELETE /api/v1/me/avatar`: takes the profile photo off. Answers the profile as it is now; repeatable. */
export const removeAvatar = (api: ApiClient): Promise<Me> => api.delete<Me>("/me/avatar");

/** `DELETE /api/v1/me { email }` (`DeleteAccountSchema`): deletes the account. Answers nothing. */
export const deleteAccount = (
  api: ApiClient,
  email: string,
  options?: RequestOptions,
): Promise<void> => api.delete<void>("/me", options, { email });
