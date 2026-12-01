import { expect, test } from "@playwright/test";
import { apiClient, arrive, audit, FEATURES_URL } from "./helpers";
import {
  ask,
  askAt,
  DEFAULT_URL,
  DUTCH,
  expectNoSidewaysScroll,
  furnish,
  marker,
  modelCalls,
  program,
  refOf,
  setLocale,
} from "./sommelier-v1plus";

/**
 * ONE WINE'S BOTTLES IN A CONVERSATION ABOUT IT (P1, private beta). Talked about one wine, then asked "how many do I
 * need for 6 people and how many of those are in my cellar?" without naming it: the answer is about that wine (from
 * the conversation's cards, kept by the server), counted by the app with the assumption shown, never the cellar's
 * totals; several wines discussed get one question back. Production runs `annotate,quantities`; the features server
 * runs more parts, the default server none: the fix is V1's own fact path, so both answer it.
 */

test.use({ baseURL: FEATURES_URL });

const shot = (name: string) => `test-results/shots/${name}-${test.info().project.name}.png`;
const REPORTED =
  "Hoeveel flessen heb ik nodig voor 6 personen en hoeveel daarvan liggen er al in mijn kelder?";

test.describe("how many of the wine we talked about", () => {
  test("the reported scenario, in Dutch: that wine only, the need for 6 with its assumption, enough", async ({
    page,
    request,
    isMobile,
  }) => {
    if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
    const { email } = await arrive(page, "stock");
    const { call } = await apiClient(request, email);
    const ids = await furnish(call);
    await setLocale(email, "nl");
    const m1 = marker();
    await program(m1, {
      content: {
        answer: "De Tignanello 2018 is een krachtige Toscaan, nu op dronk.",
        bottle_refs: [refOf(ids["Tignanello"]!)],
        verdict: "not_pairing",
        buy: [],
        used_taste: false,
      },
    });
    await page.goto("/sommelier");
    const log = page.getByRole("log", { name: "Gesprek" });
    await ask(page, `Vertel me eens over de Tignanello ${m1}`, DUTCH);
    await expect(log.getByText("krachtige Toscaan")).toBeVisible();

    // The model answers as in the report: a bottle each, and the whole cellar.
    const m2 = marker();
    await program(m2, {
      content: {
        answer:
          "Voor 6 personen heb je 6 flessen nodig. Je kelder telt 12 flessen van 4 verschillende wijnen.",
        bottle_refs: [],
        verdict: "not_pairing",
        buy: [],
        used_taste: false,
      },
    });
    await ask(page, `${REPORTED} ${m2}`, DUTCH);
    const counted = [
      "Antinori Tignanello 2018: 6 flessen in je kelder, 0 gereserveerd, 6 vrij om te openen.",
      "Voor 6 personen aan tafel: 3 flessen van 75 cl (uitgaande van ongeveer 3 glazen per persoon, 6 glazen per fles van 75 cl).",
      "Ruim genoeg: 6 vrij om te openen, 3 nodig (3 over).",
    ];
    for (const line of counted) await expect(log.getByText(line, { exact: false })).toBeVisible();
    await expect(log).not.toContainText("verschillende wijnen");
    await expect(log).not.toContainText("6 flessen nodig");
    // The model was shown that wine's facts, never the cellar's totals.
    const calls = (await modelCalls(m2)).filter((c) => c.user.includes(REPORTED));
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[0]!.user).toContain(`${refOf(ids["Tignanello"]!)} | Antinori — Tignanello | 2018`);
    expect(calls[0]!.user).toContain("Needed for 6 people at a dinner: 3 standard 75 cl bottles");
    expect(calls[0]!.user).not.toContain("different wines");
    await expectNoSidewaysScroll(page);
    await expect.poll(() => audit(page)).toEqual([]);
    await page.screenshot({ path: shot("sommelier-stock-nl"), fullPage: true });

    // Kept with the answer: the same count after a reload.
    await page.reload();
    await expect(log.getByText(counted[2]!, { exact: false })).toBeVisible();
  });

  test("several wines discussed: one question back, naming them, and no number", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "stockwhich");
    const { call } = await apiClient(request, email);
    const ids = await furnish(call);
    const m1 = marker();
    await program(m1, {
      content: {
        answer: "The Tignanello, or the Pavillon Rouge.",
        bottle_refs: [refOf(ids["Tignanello"]!), refOf(ids["Pavillon Rouge"]!)],
        verdict: "match",
        buy: [],
        used_taste: false,
      },
    });
    await page.goto("/sommelier");
    const log = page.getByRole("log", { name: "Conversation" });
    await ask(page, `What goes with roast lamb? ${m1}`);
    await expect(log.getByText("or the Pavillon Rouge")).toBeVisible();
    const m2 = marker();
    await ask(page, `How many of these do I have? ${m2}`);
    await expect(
      log.getByText(
        "Which wine do you mean: Antinori Tignanello 2018 or Château Margaux Pavillon Rouge 2015? Or name another one.",
      ),
    ).toBeVisible();
    expect(await modelCalls(m2)).toHaveLength(0);
    await expect(log).not.toContainText("Your cellar holds");

    // The reply naming one of them is counted (the clarifying answer is marked in the kept conversation).
    const m3 = marker();
    await program(m3, {
      content: {
        answer: "You have 6 bottles of it.",
        bottle_refs: [refOf(ids["Tignanello"]!)],
        verdict: "not_pairing",
        buy: [],
        used_taste: false,
      },
    });
    await ask(page, `The Tignanello ${m3}`);
    await expect(
      log.getByText(
        "Antinori Tignanello 2018: 6 bottles in your cellar, 0 reserved, 6 free to open.",
      ),
    ).toBeVisible();
  });
});

test.describe("one wine's bottles, through the API", () => {
  test.skip(({ isMobile }) => isMobile, "an API check: the screen does not take part");

  test("with no part on: the screen's hint names the wine, an id not of this household is ignored", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "stockapi");
    const { call, token } = await apiClient(request, email);
    const ids = await furnish(call);
    const m = marker();
    await program(m, {
      content: {
        answer: "You have 6 bottles of it: more than enough.",
        bottle_refs: [refOf(ids["Tignanello"]!)],
        verdict: "not_pairing",
        buy: [],
        used_taste: false,
      },
    });
    const messages = [
      { role: "user" as const, text: "Tell me about the Tignanello" },
      { role: "assistant" as const, text: "A powerful Tuscan, ready now." },
      { role: "user" as const, text: `Do I have enough of it for 8 people? ${m}` },
    ];
    const answer = await askAt(request, DEFAULT_URL, token, messages, {
      shown: [ids["Tignanello"]!],
    });
    expect(answer.stock).toMatchObject({
      wine: { vintageId: ids["Tignanello"], bottles: 6, reserved: 0, free: 6, standardFree: 6 },
      need: { guests: 8, basis: "rule", bottles: 4 },
      enough: { verdict: "more", spare: 2 },
    });
    expect(answer.facts ?? null).toBeNull();

    const other = marker();
    const elsewhere = await askAt(
      request,
      DEFAULT_URL,
      token,
      [...messages.slice(0, 2), { role: "user", text: `How many of these do I have? ${other}` }],
      { shown: ["00000000-0000-4000-8000-00000000beef"] },
    );
    expect(elsewhere.stock).toEqual({ v: 1, wine: null, candidates: [], need: null, enough: null });
    expect(await modelCalls(other)).toHaveLength(0);
  });
});
