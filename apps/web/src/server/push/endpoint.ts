import "server-only";

/** The same provider paths as migration 0072, checked again before each delivery. */
const provider =
  /^https:\/\/(?:fcm\.googleapis\.com\/fcm\/send\/|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/|web\.push\.apple\.com\/|[a-z0-9-]+\.notify\.windows\.com\/w\/)[A-Za-z0-9_./~?=+%:&-]+$/;

export const isPushEndpoint = (url: string) => url.length <= 1000 && provider.test(url);
