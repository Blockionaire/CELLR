import { describe, expect, it } from "vitest";
import { ENVIRONMENTS } from "../config/env";
import { fakeStorage, tokens } from "../test/fakes";
import { createTokenStore, sessionKey, TOMBSTONE } from "./token-store";

const BINDING = "local|http://192.168.1.20:3000|http://192.168.1.20:54321";
const make = (storage = fakeStorage(), binding = BINDING) => ({
  storage,
  store: createTokenStore({ storage, environment: "local", environments: ENVIRONMENTS, binding }),
});

describe("the token store", () => {
  it("keeps exactly the contract's fields, under a key that names the environment", async () => {
    const { storage, store } = make();
    // A whole supabase-js session has much more on it; none of that may reach the Keychain.
    const session = { ...tokens(1), user: { email: "someone" }, provider_token: "extra" };
    await store.save(session);

    expect([...storage.items.keys()]).toEqual(["cellr.session.local"]);
    expect(JSON.parse(storage.items.get("cellr.session.local")!)).toEqual({
      accessToken: "access-1",
      refreshToken: "refresh-1",
      expiresAt: 10_000,
      userId: "user-a",
      binding: BINDING,
    });
  });

  it("uses keys the Keychain accepts (letters, digits, '.', '-' and '_')", () => {
    for (const environment of ENVIRONMENTS)
      expect(sessionKey(environment)).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(new Set(ENVIRONMENTS.map(sessionKey)).size).toBe(ENVIRONMENTS.length);
  });

  it("gives back what it saved", async () => {
    const { store } = make();
    await store.save(tokens(1));
    expect(await store.load()).toEqual(tokens(1));
  });

  it("has nothing when nothing was saved", async () => {
    const { storage, store } = make();
    expect(await store.load()).toBeNull();
    expect(storage.calls).toEqual(["get cellr.session.local"]);
  });

  it("never hands out a session issued for other origins, and deletes it", async () => {
    const { storage, store } = make();
    await store.save(tokens(1));
    const moved = make(storage, "local|http://192.168.1.99:3000|http://192.168.1.99:54321");

    expect(await moved.store.load()).toBeNull();
    expect(storage.items.size).toBe(0);
  });

  it("keeps each environment's session apart", async () => {
    const storage = fakeStorage();
    const local = make(storage).store;
    const staging = createTokenStore({
      storage,
      environment: "staging",
      environments: ENVIRONMENTS,
      binding: "staging|https://api.staging.test|https://auth.staging.test",
    });
    await local.save(tokens(1));

    expect(await staging.load()).toBeNull();
    expect(await local.load()).toEqual(tokens(1)); // and reading the other one deleted nothing
  });

  it.each([
    ["not JSON", "{oops"],
    ["not an object", '"text"'],
    [
      "a missing refresh token",
      JSON.stringify({ ...tokens(1), binding: BINDING, refreshToken: "" }),
    ],
    [
      "an expiry that is not a number",
      JSON.stringify({ ...tokens(1), binding: BINDING, expiresAt: "soon" }),
    ],
    ["no binding", JSON.stringify(tokens(1))],
  ])("treats a damaged record (%s) as signed out, and deletes it", async (_, raw) => {
    const { storage, store } = make(fakeStorage({ "cellr.session.local": raw }));
    expect(await store.load()).toBeNull();
    expect(storage.items.size).toBe(0);
  });

  it("clear removes this environment's session", async () => {
    const { storage, store } = make();
    await store.save(tokens(1));
    await store.clear();
    expect(storage.items.size).toBe(0);
  });

  it("when the Keychain refuses the delete, overwrites the session with a tombstone that is never loaded", async () => {
    const { storage, store } = make();
    await store.save(tokens(1));
    storage.failing.delete = true;
    await store.clear(); // the tokens are gone, though the item is still there
    expect(storage.items.get(sessionKey("local"))).toBe(TOMBSTONE);
    storage.failing.delete = false;
    expect(await store.load()).toBeNull(); // damaged: deleted, not used
    expect(storage.items.size).toBe(0);
  });

  it("reports a clear when neither the delete nor the tombstone worked", async () => {
    const { storage, store } = make();
    await store.save(tokens(1));
    storage.failing.delete = true;
    storage.failing.set = true;
    await expect(store.clear()).rejects.toThrow("keychain delete failed");
  });

  it("clearAll removes the sessions of every environment", async () => {
    const storage = fakeStorage({
      "cellr.session.local": "a",
      "cellr.session.staging": "b",
    });
    await make(storage).store.clearAll();
    expect(storage.items.size).toBe(0);
  });

  it("clearAll tries every item even when one fails, and then reports the failure", async () => {
    const storage = fakeStorage({ "cellr.session.local": "a", "cellr.session.staging": "b" });
    const deleteItem = storage.deleteItem.bind(storage);
    storage.deleteItem = async (key) => {
      if (key === "cellr.session.local") throw new Error("keychain delete failed");
      await deleteItem(key);
    };

    await expect(make(storage).store.clearAll()).rejects.toThrow("keychain delete failed");
    expect([...storage.items.keys()]).toEqual(["cellr.session.local"]);
  });

  it("lets a Keychain failure through: the caller decides what an unreadable store means", async () => {
    const { storage, store } = make();
    storage.failing.get = true;
    await expect(store.load()).rejects.toThrow("keychain read failed");
    storage.failing.set = true;
    await expect(store.save(tokens(1))).rejects.toThrow("keychain write failed");
  });
});
