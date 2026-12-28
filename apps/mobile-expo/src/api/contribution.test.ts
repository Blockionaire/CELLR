import { CatalogContributionSchema } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { platformAnswer } from "../test/fakes";
import { createApiClient, type Fetch } from "./client";
import { fetchContribution, putContribution, type ContributionView } from "./contribution";
import { isHouseholdWrite } from "./household-header";

const HELPING: ContributionView = { mode: "opt_out", contribute: null, active: true };

function answering(respond: () => Response) {
  const fetch = vi.fn<Fetch>(async () => respond());
  const api = createApiClient({
    baseUrl: "https://cellr.test",
    session: { accessToken: async () => "access-a", renew: async () => "access-a", epoch: () => 1 },
    fetch,
  });
  return { api, fetch };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("helping the shared wine list: the web's own route", () => {
  it("is read as the server says it, no choice made included", async () => {
    const { api, fetch } = answering(() => json(HELPING));
    expect(await fetchContribution(api)).toEqual(HELPING);
    expect(fetch.mock.calls[0]![0]).toBe("https://cellr.test/api/v1/catalog-contribution");
  });

  it("is changed with a body the server's schema accepts, and names no household", async () => {
    const { api, fetch } = answering(() => json({ ...HELPING, contribute: false, active: false }));
    await putContribution(api, false);
    const [, init] = fetch.mock.calls[0]!;
    expect(init.method).toBe("PUT");
    expect(CatalogContributionSchema.parse(JSON.parse(String(init.body)))).toEqual({
      contribute: false,
    });
    expect(isHouseholdWrite("PUT", "/catalog-contribution")).toBe(false);
  });

  it('CELLR\'s own "not found" is nothing to choose; any other 404, as during a deploy, is a failure', async () => {
    const own = () => json({ error: { code: "NOT_FOUND", message: "Not found." } }, 404);
    expect((await fetchContribution(answering(own).api)).mode).toBe("off");
    for (const respond of [
      () => new Response("<html>Not found</html>", { status: 404 }),
      () => platformAnswer(404),
    ])
      await expect(fetchContribution(answering(respond).api)).rejects.toMatchObject({
        code: "INTERNAL",
      });
  });

  it("any other failure is one, never a no", async () => {
    await expect(
      fetchContribution(
        answering(() => json({ error: { code: "INTERNAL", message: "" } }, 500)).api,
      ),
    ).rejects.toMatchObject({ code: "INTERNAL" });
  });
});
