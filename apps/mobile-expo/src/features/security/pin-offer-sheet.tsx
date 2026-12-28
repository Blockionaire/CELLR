import { useQuery } from "@tanstack/react-query";
import { useRouter, useSegments } from "expo-router";
import { useEffect, useState } from "react";
import { Keyboard } from "react-native";
import { useTranslations } from "use-intl";
import { pinKey } from "../../api/keys";
import { getRuntime, type Runtime } from "../../runtime";
import { Button } from "../../ui/button";
import { aSheetIsOpen } from "../../ui/open-sheets";
import { Sheet } from "../../ui/sheet";
import { Text } from "../../ui/text";
import { useSession } from "../../ui/use-session";
import { fetchPinStatus } from "./api";
import { offerFor } from "./pin-offer";

/**
 * The offer to set a PIN (pin-offer.ts), in a sheet over the tabs: the first time someone without a PIN gets there,
 * so after signing in, and after onboarding for a new person. "Set a PIN" opens the security screen, which does the
 * rest; "Not now", the cross and a swipe all skip it for good. The root layout shows it only to someone signed in with
 * a household that is known. Over another sheet or the keyboard it does not come up: the next launch tries again.
 * Nothing is asked of the server once the offer was made, or was not needed.
 */
export function PinOfferSheet() {
  const result = getRuntime();
  const { userId } = useSession(result.ok ? result.runtime.session : null);
  if (!result.ok || !userId) return null;
  return <Offer key={userId} runtime={result.runtime} userId={userId} />;
}

function Offer({ runtime, userId }: { runtime: Runtime; userId: string }) {
  const t = useTranslations();
  const router = useRouter();
  // Over the tabs only: a sheet cannot come up over the scanner, which is one itself, and would be in the way there.
  const onTabs = useSegments()[0] === "(tabs)";
  const [made, setMade] = useState(true); // until the phone says it was not
  const [open, setOpen] = useState(false);
  const offer = runtime.pinOffer;

  useEffect(() => {
    let live = true;
    void offer.made().then((before) => {
      if (live) setMade(before);
    });
    return () => {
      live = false;
    };
  }, [offer]);

  const status = useQuery({
    queryKey: pinKey(userId),
    queryFn: ({ signal }) => fetchPinStatus(runtime.api, signal),
    enabled: !made,
  });
  const due = made || !onTabs ? "wait" : offerFor(status.data);
  useEffect(() => {
    if (due === "wait") return;
    let live = true;
    const settle = async () => {
      if (due === "needless") {
        await offer.take();
        return false;
      }
      if (aSheetIsOpen() || Keyboard.isVisible()) {
        offer.notNow();
        return false;
      }
      return offer.take();
    };
    void settle().then((show) => {
      if (!live) return;
      setMade(true);
      setOpen(show);
    });
    return () => {
      live = false;
    };
  }, [due, offer]);

  const close = () => setOpen(false);
  return (
    <Sheet
      footer={
        <>
          <Button
            needsConnection
            label={t("pin.offerYes")}
            onPress={() => {
              close();
              // With Profile under it: the tab may not have been opened yet (profile/_layout.tsx, the anchor).
              router.push("/profile/security", { withAnchor: true });
            }}
          />
          <Button kind="quiet" label={t("pin.notNow")} onPress={close} />
        </>
      }
      onClose={close}
      open={open}
      title={t("pin.offerTitle")}
    >
      <Text tone="ink2">{t("mobile.security.offer.body")}</Text>
      <Text tone="ink2" variant="small">
        {t("mobile.security.offer.later")}
      </Text>
    </Sheet>
  );
}
