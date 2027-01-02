export const $ = (id) => document.getElementById(id);
export const all = (query, f) => document.querySelectorAll(query).forEach(f);
/** The visitor asked their phone or computer for less movement. */
export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const EASE = "cubic-bezier(.22,.8,.2,1)";
