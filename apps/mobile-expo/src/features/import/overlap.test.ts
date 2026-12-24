import { slimWijnkelderBackup } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { cellarItem, oldBackup, oldBottle } from "./fixtures";
import { cellarBottles, fingerprint, plannedBottles, present, total } from "./overlap";

describe("whether a backup's bottles are in the cellar already", () => {
  const planned = plannedBottles(oldBackup());

  it("counts the bottles that would stand in the cellar, not the opened ones", () => {
    expect(total(planned)).toBe(5);
  });

  it("knows them by producer, wine and vintage, however the names are written", () => {
    const here = cellarBottles([
      cellarItem("DOMAINE VERZONNEN", "Cuvee fictief", 2019, 3),
      cellarItem("Domaine Verzonnen", "Blanc Bedacht", null, 2),
    ]);
    expect(present(planned, here)).toBe(5);
  });

  it("does not take another vintage, another wine or more bottles than the file has for it", () => {
    const here = cellarBottles([
      cellarItem("Domaine Verzonnen", "Cuvée Fictief", 2020, 3),
      cellarItem("Domaine Verzonnen", "Iets Anders", 2019, 3),
      cellarItem("Domaine Verzonnen", "Blanc Bedacht", null, 24),
    ]);
    expect(present(planned, here)).toBe(2);
    expect(present(planned, cellarBottles([]))).toBe(0);
  });

  it("counts only what came after an earlier look", () => {
    const before = cellarBottles([cellarItem("Domaine Verzonnen", "Cuvée Fictief", 2019, 2)]);
    const now = cellarBottles([cellarItem("Domaine Verzonnen", "Cuvée Fictief", 2019, 4)]);
    expect(present(planned, now, before)).toBe(2);
    expect(present(planned, before, before)).toBe(0);
  });
});

describe("knowing the same file again", () => {
  const of = (backup: Parameters<typeof slimWijnkelderBackup>[0]) =>
    fingerprint(slimWijnkelderBackup(backup));

  it("is the same for the same cellar, whatever photos or version the file carries", () => {
    const photo = oldBackup({
      versie: 2,
      flessen: oldBackup().flessen.map((f) => ({ ...f, foto: "data:image/jpeg;base64,AAAA" })),
    });
    expect(of(photo)).toBe(of(oldBackup()));
  });

  it("is this one for this file, for good: the phone still knows it after an update", () => {
    expect(fingerprint(oldBackup())).toBe("wr177ex3fm-io");
    const newer = oldBackup({
      flessen: oldBackup().flessen.map((f) => ({ ...f, huidigeWaarde: 30, druiven: ["Merlot"] })),
    });
    expect(fingerprint(newer)).toBe(fingerprint(oldBackup()));
  });

  it("is another one as soon as a bottle differs", () => {
    expect(of(oldBackup({ flessen: [oldBottle({ aantal: 4 })] }))).not.toBe(
      of(oldBackup({ flessen: [oldBottle({ aantal: 3 })] })),
    );
  });
});
