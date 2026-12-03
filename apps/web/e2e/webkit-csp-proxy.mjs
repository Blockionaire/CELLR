// A forward HTTP proxy for the WebKit e2e run only (playwright.webkit-scanner.config.ts starts it and points the
// browser at it). Playwright's Linux WebKit applies the app's `upgrade-insecure-requests` to http://localhost, so a
// page of the test servers cannot load its own scripts there. This proxy passes every request on unchanged and takes
// that one directive out of the Content-Security-Policy of the answers; nothing else of the policy is touched.
// Because it sits below the browser, it covers every context, page, port and redirect without any spec knowing.
import http from "node:http";
import net from "node:net";

const PORT = Number(process.env.WEBKIT_CSP_PROXY_PORT || 3190);
const HEALTH = "/__webkit-csp-proxy";
const strip = (value) =>
  value.replace(/\s*upgrade-insecure-requests\s*;?/g, "").replace(/;\s*$/, "");

const server = http.createServer((req, res) => {
  if (!/^http:\/\//i.test(req.url ?? "")) {
    // asked directly (the health check), not as a proxy
    res.writeHead(req.url === HEALTH ? 200 : 404, { "content-type": "text/plain" });
    return res.end(req.url === HEALTH ? "ok" : "not found");
  }
  const target = new URL(req.url);
  // only the local test servers are ever asked for; anything else is refused instead of fetched
  if (!["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)) {
    res.writeHead(502, { "content-type": "text/plain" });
    return res.end("webkit-csp-proxy: only localhost is proxied");
  }
  const headers = { ...req.headers };
  delete headers["proxy-connection"];
  const upstream = http.request(
    {
      host: "localhost",
      port: target.port || 80,
      method: req.method,
      path: target.pathname + target.search,
      headers,
    },
    (answer) => {
      const out = { ...answer.headers };
      for (const name of ["content-security-policy", "content-security-policy-report-only"]) {
        const value = out[name];
        if (typeof value === "string") out[name] = strip(value);
        else if (Array.isArray(value)) out[name] = value.map(strip);
      }
      res.writeHead(answer.statusCode ?? 502, answer.statusMessage, out);
      answer.pipe(res);
    },
  );
  upstream.on("error", (error) => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end(`webkit-csp-proxy: ${error.message}`);
  });
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
});

// CONNECT (https, or a WebSocket through a tunnel): passed through blindly, to localhost only.
server.on("connect", (req, socket, head) => {
  const [host, port] = (req.url ?? "").split(":");
  if (!["localhost", "127.0.0.1"].includes(host ?? ""))
    return socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
  const upstream = net.connect(Number(port), "localhost", () => {
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

server.listen(PORT, "127.0.0.1", () => console.log(`webkit-csp-proxy on http://127.0.0.1:${PORT}`));
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => server.close(() => process.exit(0)));
