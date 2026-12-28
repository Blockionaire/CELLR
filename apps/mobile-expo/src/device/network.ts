import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from "expo-network";
import { AppState } from "react-native";
import type { Connection } from "../offline/connection";
import type { SavedCopies } from "../offline/saved-copy";

/** Only a definite "no" is offline: what the iPhone does not know yet, the request itself finds out. */
const saysNo = (state: NetworkState): boolean =>
  state.isConnected === false || state.isInternetReachable === false;

/**
 * What the iPhone says about its connection and about the app being in front, handed on for as long as the app runs
 * (runtime.ts, once): to the one store of offline/connection.ts and to the saved copy.
 */
export function watchPhone(
  connection: Pick<Connection, "setPhoneOffline">,
  copies: Pick<SavedCopies, "askAgain" | "leaving">,
): void {
  const read = () =>
    getNetworkStateAsync().then(
      (state) => connection.setPhoneOffline(saysNo(state)),
      () => undefined,
    );
  void read();
  addNetworkStateListener((state) => connection.setPhoneOffline(saysNo(state)));
  AppState.addEventListener("change", (state) => {
    if (state === "active") void read().then(() => copies.askAgain());
    if (state === "background") void copies.leaving();
  });
}
