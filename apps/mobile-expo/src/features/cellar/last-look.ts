/** The two ways the cellar shows its places. */
export type PlaceLook = "racks" | "3d";

/**
 * How the person last looked at their places on the Cellar screen or on "Where it is", so that "Where is it?" opens the
 * same way. In memory, as the Cellar screen's own view: Racks again after the app closes. Nothing about anyone's
 * wines, so it is not on the wipe's list.
 */
let last: PlaceLook = "racks";

export const lastLook = (): PlaceLook => last;
export const looked = (look: PlaceLook): void => {
  last = look;
};
