import { expect, it, vi } from "vitest";
import { onPictureCame, pictureLoaded } from "./picture-came";

it("tells of a picture that came over the internet, not of one the phone had", () => {
  const came = vi.fn();
  const stop = onPictureCame(came);
  pictureLoaded({ cacheType: "disk" });
  pictureLoaded({ cacheType: "memory" });
  expect(came).not.toHaveBeenCalled();
  pictureLoaded({ cacheType: "none" });
  expect(came).toHaveBeenCalledTimes(1);
  stop();
  pictureLoaded({ cacheType: "none" });
  expect(came).toHaveBeenCalledTimes(1);
});
