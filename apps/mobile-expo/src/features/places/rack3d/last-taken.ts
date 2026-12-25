/**
 * The last bottle taken out of each place (place id, then bottle id), for the gold ring round its spot. In memory: gone
 * when the app closes and at sign-out (wipe.ts), so that nobody sees what the person before them looked at. Apart from
 * the view, so that the wipe does not load Three.js.
 */
export const lastTaken = new Map<string, string>();
