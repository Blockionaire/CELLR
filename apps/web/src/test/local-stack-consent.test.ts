import { describe, expect, it } from "vitest";
import {
  isLocalDatabase,
  startMockSupabase,
} from "../../../../scripts/local-stack/mock-supabase.mjs";

/**
 * The end-to-end stack writes a consent for everyone it signs in (`aiConsentOnSignIn`, mock-supabase.mjs). That is
 * for its own throwaway database only: given any other database it refuses to start.
 */
describe("the local stack's automatic consent", () => {
  it("knows a database on this machine from one elsewhere", () => {
    for (const url of [
      "postgres://postgres:postgres@localhost:54322/postgres",
      "postgresql://u@127.0.0.1:5432/x",
      "postgres://u@[::1]:5432/x",
      "postgres:///x?host=/var/run/postgresql",
      "postgres://u@localhost:54322/x?host=127.0.0.1&host=localhost",
    ])
      expect(isLocalDatabase(url), url).toBe(true);
    for (const url of [
      "postgres://u@db.example.com:5432/x",
      "postgres://u@127.0.0.1.example.com/x",
      "postgres://u@localhost.example.com/x",
      "postgres:///x?host=db.example.com",
      "postgres://u@localhost/x?host=db.example.com",
      // repeated: pg takes the last one; each must be local, whichever it takes
      "postgres://u@localhost/x?host=localhost&host=db.example.com",
      "postgres:///x?host=db.example.com&host=/var/run/postgresql",
      "postgres://u@localhost/x?host=",
      "postgres://u@localhost/x?host=localhost,db.example.com",
      // no host at all: pg would take PGHOST or its default, which is not known here
      "postgres:///x",
      "postgres:///x?sslmode=disable",
      "not a url",
    ])
      expect(isLocalDatabase(url), url).toBe(false);
  });

  it("will not start with it on for a database elsewhere", async () => {
    await expect(
      startMockSupabase({
        port: 0,
        pgUrl: "postgres://u@db.example.com:5432/x",
        aiConsentOnSignIn: true,
      }),
    ).rejects.toThrow(/local stack's own database/);
  });
});
