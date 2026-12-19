import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EnvironmentBadge } from "./environment-badge";

describe("EnvironmentBadge", () => {
  const html = renderToStaticMarkup(<EnvironmentBadge />);

  it("says where you are, in words", () => {
    expect(html).toContain(">Staging<");
    expect(html).toContain('data-testid="environment-badge"');
  });

  it("never takes a tap, stays under the notch and out of print", () => {
    expect(html).toContain("pointer-events-none");
    expect(html).toContain("env(safe-area-inset-top)");
    expect(html).toContain("print:hidden");
  });

  it("is solid in both themes: the page's own ink and canvas, turned around", () => {
    expect(html).toContain("bg-ink");
    expect(html).toContain("text-canvas");
  });
});
