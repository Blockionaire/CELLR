import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { AddMessages } from "./add-messages";
import { FRAME_MESSAGES, pickMessages } from "./client-messages";

/**
 * The outermost layer, for the root layout: locale, time zone and formats of the request, and the translations of
 * the frame only. See `client-messages.ts` for the three layers and the test that holds them.
 */
export async function FrameMessages({ children }: { children: React.ReactNode }) {
  return (
    <NextIntlClientProvider messages={pickMessages(await getMessages(), FRAME_MESSAGES)}>
      {children}
    </NextIntlClientProvider>
  );
}

/**
 * Hands the client components inside it the namespaces (or single paths) named here, on top of what the layers
 * above hand over.
 */
export async function ClientMessages({
  namespaces,
  children,
}: {
  /** What the client components inside use beyond the layers above: "scan", or a single path "ratings.title". */
  namespaces: readonly string[];
  children: React.ReactNode;
}) {
  return (
    <AddMessages messages={pickMessages(await getMessages(), namespaces)}>{children}</AddMessages>
  );
}
