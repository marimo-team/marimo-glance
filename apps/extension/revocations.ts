import { browser } from "wxt/browser";
import { originPattern } from "./enabled-hosts";

interface OriginsRevoked {
  type: "origins-revoked";
  origins: string[];
}

function isOriginsRevoked(message: unknown): message is OriginsRevoked {
  if (typeof message !== "object" || message === null) return false;
  const { type, origins } = message as Record<string, unknown>;
  return (
    type === "origins-revoked" &&
    Array.isArray(origins) &&
    origins.every((origin) => typeof origin === "string")
  );
}

/**
 * Tell every open tab which match patterns lost their permission. Unregistering
 * only stops future injection: the browser keeps running scripts already in a page.
 */
export async function announceRevoked(origins: string[]): Promise<void> {
  if (origins.length === 0) return;
  const message: OriginsRevoked = { type: "origins-revoked", origins };
  const tabs = await browser.tabs.query({});
  // Tabs without this extension's content script reject the message.
  await Promise.allSettled(
    tabs.flatMap((tab) =>
      tab.id === undefined ? [] : [browser.tabs.sendMessage(tab.id, message)],
    ),
  );
}

/** Call `onRevoked` once the permission for `origin` is revoked. Returns the unsubscribe. */
export function watchRevoked(origin: string, onRevoked: () => void): () => void {
  const pattern = originPattern(origin);
  const listener = (message: unknown) => {
    if (isOriginsRevoked(message) && message.origins.includes(pattern)) onRevoked();
  };
  browser.runtime.onMessage.addListener(listener);
  return () => browser.runtime.onMessage.removeListener(listener);
}
