import { notFound, redirect } from "next/navigation";
import { isDesignGalleryEnabled } from "@/server/env";

export default function PrototypesIndex() {
  // the layout closes this too; a redirect must not be the one thing that answers where the gallery is off
  if (!isDesignGalleryEnabled()) notFound();
  redirect("/design/prototypes/home");
}
