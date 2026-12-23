import { expect, test } from "@playwright/test";
import { PREVIEW_URL } from "./helpers";

// Windows High Contrast (forced colours) takes every background away: what is drawn with a background alone keeps a
// system colour or an outline (issue 224).
const phone = () => test.info().project.name === "phone";

test("in forced colours (Windows High Contrast) the drinking window's 'now' mark is still drawn (issue 224)", async ({
  page,
}) => {
  test.skip(phone(), "one browser is enough: the rule is the style sheet's");
  await page.emulateMedia({ forcedColors: "active" });
  // The chart kit's drinking window stands in /design, open on the server that calls itself a preview.
  await page.goto(`${PREVIEW_URL}/design`);
  const mark = page.getByTestId("drink-window-now").first();
  await mark.scrollIntoViewIfNeeded();
  const at = (await mark.boundingBox())!;
  // The top of the mark stands above the track: there it is the mark against the page, or nothing at all.
  const clip = { x: Math.floor(at.x), y: Math.floor(at.y), width: 2, height: 3 };
  const drawn = await page.screenshot({ clip });
  const beside = await page.screenshot({ clip: { ...clip, x: clip.x + 8 } });
  expect(drawn.equals(beside), "the mark has the page's own colour: it is not drawn").toBe(false);
  // And the check itself sees the difference: without the rule the mark is the page's colour, as it was.
  await mark.evaluate((el) => el.classList.remove("forced-colors:bg-[CanvasText]"));
  expect((await page.screenshot({ clip })).equals(beside), "without the rule").toBe(true);
});
