import type { WishlistItem } from "@cellr/domain";
import { useState } from "react";
import { updateWish } from "../../api/wishlist";
import { Button } from "../../ui/button";
import { Sheet } from "../../ui/sheet";
import type { AccountScope } from "../account/hooks";
import { useRefreshingWrite } from "../mine/hooks";
import { WriteFailed } from "../mine/read-screen";
import type { Translate } from "../places/copy";
import { WishFields } from "./wish-fields";
import { checkWish, wishTextOf } from "./writes";

/**
 * "Edit this wish", as the web's sheet: the vintage, the price and the note. A failure keeps what was typed; the
 * values are sent as they are, so a second try after a lost answer changes nothing more. Mounted afresh per wish.
 */
export function EditWishSheet({
  scope,
  item,
  currency,
  onClose,
  onSaved,
  t,
}: {
  scope: AccountScope;
  item: WishlistItem;
  currency: string;
  onClose: () => void;
  onSaved: () => void;
  t: Translate;
}) {
  const [text, setText] = useState(() => wishTextOf(item));
  const [submitted, setSubmitted] = useState(false);
  const save = useRefreshingWrite<WishlistItem>(scope, ["wishlist"]);
  const pending = save.state.status === "pending";
  const submit = async () => {
    setSubmitted(true);
    const checked = checkWish(text);
    if (!checked.ok || save.busy()) return;
    const outcome = await save.run(() => updateWish(scope.api, item.id, checked.values));
    if (outcome.status === "done") onSaved();
  };
  return (
    <Sheet
      footer={<Button busy={pending} label={t("common.save")} onPress={() => void submit()} />}
      onClose={onClose}
      open
      subtitle={`${item.producer} · ${item.wineName}`}
      title={t("wishlist.editTitle")}
    >
      <WishFields
        currency={currency}
        disabled={pending}
        onChange={setText}
        submitted={submitted}
        t={t}
        text={text}
      />
      <WriteFailed state={save.state} t={t} />
    </Sheet>
  );
}
