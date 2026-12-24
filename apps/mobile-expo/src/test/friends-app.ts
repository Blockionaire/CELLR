import { QueryClient } from "@tanstack/react-query";
import { vi } from "vitest";
import { createApiClient, type Fetch } from "../api/client";
import { fakeFriends } from "./fake-friends";

export const ME = "user-a";

/**
 * The friends area without screens: the real API client and a real query cache, over the stand-in server's friends
 * routes (fake-friends.ts). `network` is what goes over the line, to be lost or refused in a test.
 */
export function friendsApp() {
  let ids = 0;
  const friends = fakeFriends((prefix) => `${prefix}-${++ids}`);
  friends.person(ME, "ann", "AAAA2345", "Ann");
  const answer: Fetch = async (input, init) => {
    const url = new URL(input);
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const response = friends.route(ME, init.method ?? "GET", path, body, url.searchParams);
    if (!response) throw new Error(`not in the stand-in: ${init.method} ${path}`);
    return response;
  };
  const network = vi.fn<Fetch>(answer);
  const session = { epoch: 1 };
  const api = createApiClient({
    baseUrl: "https://cellr.test",
    session: {
      accessToken: async () => "access-a",
      renew: async () => "access-a",
      epoch: () => session.epoch,
    },
    fetch: network,
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const noAnswer = () => Promise.reject(new TypeError("Network request failed"));
  return {
    api,
    client,
    friends,
    network,
    session,
    /** The next request arrives, and its answer does not. */
    loseAnswer: () =>
      network.mockImplementationOnce(async (input, init) => {
        await answer(input, init);
        return noAnswer();
      }),
    /** Nothing arrives any more, until `online`. */
    offline: () => network.mockImplementation(noAnswer),
    online: () => network.mockImplementation(answer),
    /** Only these requests still arrive ("DELETE", for one). */
    onlyMethod: (method: string) =>
      network.mockImplementation((input, init) =>
        init.method === method ? answer(input, init) : noAnswer(),
      ),
    /** The requests so far, as "METHOD /path". */
    sent: () =>
      network.mock.calls.map(
        ([input, init]) =>
          `${init.method ?? "GET"} ${new URL(input).pathname.replace("/api/v1", "")}`,
      ),
  };
}
