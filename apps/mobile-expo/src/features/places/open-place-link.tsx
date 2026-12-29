import { useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { placeLink } from "./place-link";

/**
 * Opens the place of a link that had to wait (place-link.ts), once there is a household and the tabs are in front: over the
 * Places tab, so that Back leads to the places.
 */
export function OpenPlaceLink() {
  const router = useRouter();
  const onTabs = useSegments()[0] === "(tabs)";
  useEffect(() => placeLink.canOpen(), []);
  useEffect(() => {
    if (!onTabs) return;
    const open = () => {
      const id = placeLink.take();
      if (id === null) return;
      router.navigate("/places");
      router.push({ pathname: "/places/[id]", params: { id } });
    };
    open();
    return placeLink.subscribe(open);
  }, [onTabs, router]);
  return null;
}
