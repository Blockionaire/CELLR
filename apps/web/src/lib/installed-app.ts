/** In the browser: is this page open as the app on a home screen? iOS's own flag counts too, beside the standard one. */
export const isInstalledApp = (): boolean =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
