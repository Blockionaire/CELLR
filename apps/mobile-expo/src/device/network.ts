import {
  addNetworkStateListener,
  getNetworkStateAsync,
  NetworkStateType,
  type NetworkState,
} from "expo-network";
import { AppState } from "react-native";
import type { Connection } from "../offline/connection";
import type { SavedCopies } from "../offline/saved-copy";

/** Only a definite "no" is offline: what the iPhone does not know yet, the request itself finds out. */
const saysNo = (state: NetworkState): boolean =>
  state.isConnected === false || state.isInternetReachable === false;

/** Not known is not Wi-Fi. A hotspot and Low Data Mode look like any other Wi-Fi: expo-network does not tell them apart. */
const onWifi = ({ type }: NetworkState): boolean =>
  type === NetworkStateType.WIFI || type === NetworkStateType.ETHERNET;

/**
 * What the iPhone says about its connection and about the app being in front, handed on for as long as the app runs
 * (runtime.ts, once): to the one store of offline/connection.ts and to the saved copy.
 */
export function watchPhone(
  connection: Pick<Connection, "setPhoneOffline" | "setWifi">,
  copies: Pick<SavedCopies, "askAgain" | "leaving">,
): void {
  const tell = (state: NetworkState) => {
    connection.setWifi(onWifi(state));
    connection.setPhoneOffline(saysNo(state));
  };
  const read = () => getNetworkStateAsync().then(tell, () => undefined);
  void read();
  addNetworkStateListener(tell);
  AppState.addEventListener("change", (state) => {
    if (state === "active") void read().then(() => copies.askAgain());
    if (state === "background") void copies.leaving();
  });
}
