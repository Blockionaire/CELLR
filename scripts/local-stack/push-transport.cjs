// Loaded only by Playwright's server processes. Keep the provider check in
// the app and database intact, and route the local fixtures to the TLS receiver.
const https = require("node:https");
const request = https.request;
https.request = function (options, ...args) {
  if (options?.hostname === "web.push.apple.com") {
    if (!/^\/push\/[\w-]+$/.test(options.path)) throw new Error("Unexpected test push path");
    options = { ...options, hostname: "127.0.0.1", port: Number(process.env.PUSH_PORT ?? 54331) };
  }
  return request.call(this, options, ...args);
};
