// Match scripts/local-stack/up.mjs. CI builds the browser bundle for the same loopback gateway.
export const STACK = `http://localhost:${Number(process.env.MOCK_PORT ?? 54321)}`;
