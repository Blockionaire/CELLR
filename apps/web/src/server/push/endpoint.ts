import "server-only";

/** The same providers as private.push_provider_allowed (migration 0070), checked again before each delivery. */
const provider =
  /^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm\/send|wp)\/|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/|web\.push\.apple\.com\/|[a-z0-9-]+\.notify\.windows\.com\/w\/)[A-Za-z0-9_./~?=+%:&-]+$/;
/** A `.` or `..` path segment, or an encoded dot anywhere: never part of a provider's endpoint. */
const dotSegment = /\/\.{1,2}(?:[/?]|$)|%2e/i;

export const isPushEndpoint = (url: string) =>
  url.length <= 1000 && provider.test(url) && !dotSegment.test(url);
