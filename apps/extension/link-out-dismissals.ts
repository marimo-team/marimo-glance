import type { DismissalStore } from "@marimo/extension-runtime";
import { browser } from "wxt/browser";
import { watchLocalStorage } from "./watch-local-storage";

// One key per entry, so writes from different tabs never overwrite each other.
const SITE_PREFIX = "dismissedSite:";
const NOTEBOOK_PREFIX = "dismissedNotebook:";

const siteKey = (site: string) => `${SITE_PREFIX}${site}`;
const notebookKey = (sourceUrl: string) => `${NOTEBOOK_PREFIX}${sourceUrl}`;

async function anyDismissed(keys: string[]): Promise<boolean> {
  const stored = await browser.storage.local.get(keys);
  return keys.some((key) => stored[key] === true);
}

interface LinkOutDismissals extends DismissalStore {
  isSiteDismissed(site: string): Promise<boolean>;
  restoreSite(site: string): Promise<void>;
}

/** The molab pill's dismissals, kept in `storage.local` and shared by every tab and the popup. */
export const linkOutDismissals: LinkOutDismissals = {
  isDismissed({ sourceUrl, site }) {
    return anyDismissed([siteKey(site), notebookKey(sourceUrl)]);
  },

  async dismiss(dismissal) {
    const key =
      dismissal.scope === "site" ? siteKey(dismissal.site) : notebookKey(dismissal.sourceUrl);
    await browser.storage.local.set({ [key]: true });
  },

  subscribe(onChange) {
    return watchLocalStorage(
      (key) => key.startsWith(SITE_PREFIX) || key.startsWith(NOTEBOOK_PREFIX),
      onChange,
    );
  },

  isSiteDismissed(site) {
    return anyDismissed([siteKey(site)]);
  },

  async restoreSite(site) {
    await browser.storage.local.remove(siteKey(site));
  },
};
