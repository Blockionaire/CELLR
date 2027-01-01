import { NextIntlClientProvider } from "next-intl";
import type { FormEvent, ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VintageDetail, WineSummary } from "@cellr/domain";
import { ApiError } from "@/lib/api";
import { livePage } from "@/test/pressing";
import { ToastProvider } from "@/ui/toast";
import en from "../../../messages/en.json";
import { EditForm } from "./edit-sheet";

vi.mock("react", async (real) => (await import("@/test/pressing")).keepingState(await real()));
vi.mock("@/ui/button", async (real) =>
  (await import("@/test/pressing")).pressableButton(await real()),
);
vi.mock("@/ui/field", async (real) => (await import("@/test/pressing")).typableField(await real()));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("./go-on", () => ({ goOnFrom: vi.fn() }));
const server = vi.hoisted(() => ({ save: vi.fn(), purchase: vi.fn(), wines: [] as unknown[] }));
vi.mock("./hooks", () => {
  const nothing = () => ({ isPending: false, mutateAsync: vi.fn() });
  return {
    useWines: () => ({ data: server.wines }),
    useUpdateWine: () => ({ isPending: false, mutateAsync: server.save }),
    useUpdatePurchase: () => ({ isPending: false, mutateAsync: server.purchase }),
    useSetBottleYear: nothing,
  };
});

const right: WineSummary = {
  id: "w2",
  producer: "Maison Voorbeeld",
  name: "Vieilles Vignes",
  type: "white",
  countryCode: "FR",
  region: "Alsace",
};
const TAKEN = en.errors.known.makerWine;

function page(producerEditable: boolean, producer = "Riesling", bottles: unknown[] = []) {
  const onMove = vi.fn();
  const onClose = vi.fn();
  const detail = {
    vintageId: "v1",
    year: 2019,
    bottles,
    currency: "EUR",
    wine: {
      id: "w1",
      producer,
      name: "Vieilles Vignes",
      type: "white",
      countryCode: "FR",
      region: "Alsace",
      appellation: null,
      grapes: [],
      favorite: false,
      ...(producerEditable ? { producerEditable } : {}),
    },
  } as unknown as VintageDetail;
  let submit: (event: FormEvent) => Promise<void>;
  const live = livePage(
    (node: ReactNode) =>
      renderToStaticMarkup(
        <NextIntlClientProvider
          locale="en"
          messages={en}
          timeZone="Europe/Amsterdam"
          onError={(error) => {
            throw error;
          }}
        >
          <ToastProvider>{node}</ToastProvider>
        </NextIntlClientProvider>,
      ),
    () => {
      const form = EditForm({ detail, onClose, onMove }) as ReactElement<{
        onSubmit: typeof submit;
      }>;
      submit = form.props.onSubmit;
      return form;
    },
  );
  const save = async () => {
    await submit({ preventDefault: () => undefined } as FormEvent);
    // drawn again with what the saving said: the name is typed as it stands
    await live.type("Wine name", live.value("Wine name"));
  };
  return { ...live, save, onMove, onClose };
}

describe("who made it, in the edit sheet", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    server.save.mockResolvedValue({});
    server.wines = [];
  });

  it("has no field for it until the server says that it can be corrected", () => {
    const sheet = page(false);
    expect(sheet.html()).not.toContain(">Producer<");
    expect(sheet.text()).not.toContain("is a grape");
  });

  it("says at once that a grape made no wine, and puts it where it belongs", async () => {
    const sheet = page(true);
    expect(sheet.text()).toContain("“Riesling” is a grape. Who made the wine?");
    // nothing was changed yet, so nothing goes
    expect(sheet.text()).not.toContain(en.editWine.makerGoes);
    await sheet.press(en.addBottle.fieldCheck.toGrapes);
    expect(sheet.value("Producer")).toBe("");
    await sheet.type("Producer", "Maison Voorbeeld");
    expect(sheet.text()).toContain(en.editWine.makerGoes);
    await sheet.save();
    expect(server.save).toHaveBeenCalledWith({
      wineId: "w1",
      patch: { producer: "Maison Voorbeeld", producerWas: "Riesling", grapes: ["Riesling"] },
    });
    expect(sheet.onClose).toHaveBeenCalledOnce();
  });

  it("does not send a producer that nobody touched", async () => {
    const sheet = page(true);
    await sheet.type("Region", "Elzas");
    await sheet.save();
    expect(server.save).toHaveBeenCalledWith({ wineId: "w1", patch: { region: "Elzas" } });
  });

  it("asks whether it is a wine they have, never this one itself, and moves the bottles there", async () => {
    server.wines = [{ ...right, id: "w1", producer: "Riesling" }, right];
    const sheet = page(true);
    expect(sheet.text()).not.toContain("Is it that one?");
    await sheet.type("Producer", "Maison Voorbeeld");
    expect(sheet.text()).toContain("You have Maison Voorbeeld Vieilles Vignes. Is it that one?");
    await sheet.press(en.editWine.makerMove);
    expect(sheet.onMove).toHaveBeenCalledExactlyOnceWith(right);
    expect(server.save).not.toHaveBeenCalled();
  });

  it("when the server knows such a wine and this page does not: the person chooses it", async () => {
    server.save.mockRejectedValue(new ApiError("CONFLICT", TAKEN, false));
    const sheet = page(true);
    await sheet.type("Producer", "Maison Voorbeeld");
    await sheet.save();
    expect(sheet.onClose).not.toHaveBeenCalled();
    expect(sheet.text()).toContain(TAKEN);
    await sheet.press(en.editWine.makerMove);
    expect(sheet.onMove).toHaveBeenCalledExactlyOnceWith(null);
    // of another producer it was not said
    await sheet.type("Producer", "Domaine Exemple");
    expect(sheet.html()).not.toContain(`>${en.editWine.makerMove}<`);
  });

  it("says what the server refused or saved only in part, and stays open to finish it", async () => {
    const { makerNameFirst, makerSaved } = en.errors.known;
    const sheet = page(true);
    await sheet.type("Producer", "Maison Voorbeeld");
    for (const message of [makerNameFirst, makerSaved]) {
      server.save.mockRejectedValue(new ApiError("CONFLICT", message, false));
      await sheet.save();
      expect(sheet.text()).toContain(message);
    }
    expect(sheet.onClose).not.toHaveBeenCalled();
  });

  it("says that the producer was saved when what was paid is refused after it", async () => {
    server.purchase.mockRejectedValue(new ApiError("CONFLICT", "We couldn't save that.", false));
    const bottle = { id: "b1", priceCents: null, purchasedAt: null, locationLabel: null };
    const sheet = page(true, "Riesling", [bottle]);
    await sheet.type(en.editWine.shopLabel, "Wijnhandel");
    await sheet.save();
    // no producer was saved, so nothing is said of one
    expect(sheet.text()).not.toContain(en.errors.known.makerSaved);
    await sheet.type("Producer", "Maison Voorbeeld");
    await sheet.save();
    expect(sheet.text()).toContain(`${en.errors.known.makerSaved} ${en.errors.known.saveFailed}`);
    expect(sheet.onClose).not.toHaveBeenCalled();
  });

  it("holds nothing back: a producer that looks like a place is saved when they say so", async () => {
    const sheet = page(true, "Maison Alpha");
    await sheet.type("Producer", "Bordeaux");
    expect(sheet.text()).toContain("“Bordeaux” is a place.");
    await sheet.save();
    expect(server.save).toHaveBeenCalledOnce();
  });
});
