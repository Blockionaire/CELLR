import type { NetworkState } from "expo-network";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createConnection } from "../offline/connection";
import { watchPhone } from "./network";

const phone = vi.hoisted(() => ({
  state: {} as NetworkState,
  network: (_: NetworkState) => {},
  app: (_: string) => {},
}));
vi.mock("expo-network", () => ({
  NetworkStateType: { WIFI: "WIFI", ETHERNET: "ETHERNET", CELLULAR: "CELLULAR" },
  getNetworkStateAsync: async () => phone.state,
  addNetworkStateListener: (listener: typeof phone.network) => void (phone.network = listener),
}));
vi.mock("react-native", () => ({
  AppState: { addEventListener: (_: string, l: typeof phone.app) => void (phone.app = l) },
}));

const settle = () => new Promise((resolve) => setTimeout(resolve));

function watched(state: NetworkState) {
  phone.state = state;
  const connection = createConnection();
  const copies = { askAgain: vi.fn(), leaving: vi.fn(async () => undefined) };
  const kept = { written: vi.fn(async () => undefined) };
  const batch = { away: vi.fn(), back: vi.fn() };
  const press = { drop: vi.fn() };
  watchPhone(connection, copies, kept, batch, press);
  return { connection, copies, kept, batch, press };
}

beforeEach(() => void (phone.state = {}));

describe("what the iPhone says about its connection", () => {
  it("is offline only with a definite no", async () => {
    const { connection } = watched({});
    await settle();
    expect(connection.readOnly()).toBe(false);
    phone.network({ isConnected: true, isInternetReachable: false });
    expect(connection.readOnly()).toBe(true);
    phone.network({ isConnected: true, isInternetReachable: true });
    expect(connection.readOnly()).toBe(false);
    phone.network({ isConnected: false });
    expect(connection.readOnly()).toBe(true);
  });

  it("is on Wi-Fi only when it says so", async () => {
    const { connection } = watched({ isConnected: true });
    await settle();
    expect(connection.get().wifi).toBe(false);
    for (const [type, wifi] of [
      ["WIFI", true],
      ["CELLULAR", false],
      ["ETHERNET", true],
      ["UNKNOWN", false],
    ] as const) {
      phone.network({ isConnected: true, type } as NetworkState);
      expect(connection.get().wifi).toBe(wifi);
    }
  });

  it("is wrong when CELLR answers: then things may be changed, until the iPhone says no again", async () => {
    const { connection } = watched({ isConnected: false });
    await settle();
    expect(connection.readOnly()).toBe(true);
    connection.answered();
    expect(connection.readOnly()).toBe(false);
    phone.network({ isConnected: false });
    expect(connection.readOnly()).toBe(true);
    // a copy on screen is another matter: one answer does not make it new
    connection.showCopy(1);
    connection.answered();
    expect(connection.readOnly()).toBe(true);
  });

  it("is asked at the start, and again before the server is when the app comes to the front", async () => {
    const { connection, copies, kept, batch } = watched({ isConnected: false });
    await settle();
    expect(connection.readOnly()).toBe(true);
    phone.state = { isConnected: true, isInternetReachable: true };
    copies.askAgain.mockImplementation(() => expect(connection.readOnly()).toBe(false));
    phone.app("active");
    await settle();
    expect(copies.askAgain).toHaveBeenCalledOnce();
    expect(copies.leaving).not.toHaveBeenCalled();
    expect(kept.written).not.toHaveBeenCalled();
    expect(batch.back).toHaveBeenCalledOnce();
    phone.app("inactive"); // a look at the notifications is not leaving
    expect(batch.away).not.toHaveBeenCalled();
    phone.app("background");
    expect(batch.away).toHaveBeenCalledOnce();
    expect(copies.leaving).toHaveBeenCalledOnce();
    expect(kept.written).toHaveBeenCalledOnce();
  });

  it("ends a press that waits as soon as the app is not in front, not when it comes back", async () => {
    const { press } = watched({});
    phone.app("active");
    expect(press.drop).not.toHaveBeenCalled();
    phone.app("inactive"); // the iPhone is being locked
    expect(press.drop).toHaveBeenCalledOnce();
    phone.app("background");
    phone.app("active");
    expect(press.drop).toHaveBeenCalledTimes(2);
  });
});
