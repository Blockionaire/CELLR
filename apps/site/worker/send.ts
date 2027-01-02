/**
 * For the scripts of the Worker's own pages: fetch that tries again. A phone drops a page's connection while another app is in
 * front (to copy the password, say). Safari then repeats a page load by itself, but never a POST: the first one after coming
 * back fails with "Load failed". The site's own pages do the same in src/scripts/waitlist.js.
 */
export const SEND = `const send = async (path, init, patience = 15000) => {
  for (let left = 2; ; left--) {
    try { return await fetch(path, { ...init, signal: AbortSignal.timeout(patience) }); }
    catch (error) { if (!left) throw error; await new Promise((go) => setTimeout(go, left === 2 ? 250 : 1500)); }
  }
};`;
