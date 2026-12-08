import { browser } from "wxt/browser";
import { enabledOrigins, originPattern } from "./enabled-hosts";
import { serialized } from "./serialized";

const CONTENT_SCRIPT = "/content-scripts/content.js";

/** The browser's API for content scripts registered at runtime. */
interface ScriptRegistry {
  /** The match patterns this extension has registered. */
  registered(): Promise<string[]>;
  register(patterns: string[]): Promise<void>;
  unregister(patterns: string[]): Promise<void>;
  /** Start the script in a tab that is already open. */
  inject(tabId: number): Promise<void>;
}

/**
 * Register the content script for exactly the enabled origins, and start it in
 * open tabs of newly registered ones: a fresh grant does not inject, and
 * reloading would cost the user their page. Unchanged registrations are left
 * alone, so a page loading mid-sync still gets the script. Serialized, since
 * concurrent syncs would race on the registrations.
 *
 * Never persisted across sessions: a persisted registration would outlive a
 * permission revoked while the extension was not running.
 */
export const syncRegistrations = serialized(async () => {
  const registry = currentRegistry();
  const wanted = (await enabledOrigins()).map(originPattern);
  const registered = await registry.registered();
  const added = wanted.filter((pattern) => !registered.includes(pattern));
  const removed = registered.filter((pattern) => !wanted.includes(pattern));

  await registry.unregister(removed);
  await registry.register(added);
  if (added.length > 0) await injectIntoOpenTabs(registry, added);
});

async function injectIntoOpenTabs(registry: ScriptRegistry, patterns: string[]): Promise<void> {
  const tabs = await browser.tabs.query({ url: patterns });
  await Promise.allSettled(
    tabs.flatMap((tab) => (tab.id === undefined ? [] : [registry.inject(tab.id)])),
  );
}

function currentRegistry(): ScriptRegistry {
  // Typed as always present, but the Firefox build has no `scripting` permission.
  const hasScripting = Boolean(browser.scripting?.registerContentScripts);
  return hasScripting ? scriptingRegistry : contentScriptsRegistry;
}

const ID_PREFIX = "enabled:";

const scriptingRegistry: ScriptRegistry = {
  async registered() {
    return (await browser.scripting.getRegisteredContentScripts())
      .map((script) => script.id)
      .filter((id) => id.startsWith(ID_PREFIX))
      .map((id) => id.slice(ID_PREFIX.length));
  },

  async register(patterns) {
    if (patterns.length === 0) return;
    await browser.scripting.registerContentScripts(
      patterns.map((pattern) => ({
        id: `${ID_PREFIX}${pattern}`,
        matches: [pattern],
        js: [CONTENT_SCRIPT],
        runAt: "document_idle" as const,
        persistAcrossSessions: false,
      })),
    );
  },

  async unregister(patterns) {
    if (patterns.length === 0) return;
    await browser.scripting.unregisterContentScripts({
      ids: patterns.map((pattern) => `${ID_PREFIX}${pattern}`),
    });
  },

  async inject(tabId) {
    await browser.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT] });
  },
};

/** Firefox MV2's registration APIs, which WXT's MV3 types leave out. */
interface Mv2Browser {
  contentScripts: {
    register(options: {
      matches: string[];
      js: { file: string }[];
      runAt: "document_idle";
    }): Promise<{ unregister(): Promise<void> }>;
  };
  tabs: { executeScript(tabId: number, details: { file: string }): Promise<unknown[]> };
}

const mv2 = () => browser as unknown as Mv2Browser;

// MV2 cannot list registrations, so they are tracked here. The MV2 background
// page is persistent, so this lives exactly as long as they do.
const mv2Handles = new Map<string, { unregister(): Promise<void> }>();

const contentScriptsRegistry: ScriptRegistry = {
  async registered() {
    return [...mv2Handles.keys()];
  },

  async register(patterns) {
    for (const pattern of patterns) {
      const handle = await mv2().contentScripts.register({
        matches: [pattern],
        js: [{ file: CONTENT_SCRIPT }],
        runAt: "document_idle",
      });
      mv2Handles.set(pattern, handle);
    }
  },

  async unregister(patterns) {
    for (const pattern of patterns) {
      await mv2Handles.get(pattern)?.unregister();
      mv2Handles.delete(pattern);
    }
  },

  async inject(tabId) {
    await mv2().tabs.executeScript(tabId, { file: CONTENT_SCRIPT });
  },
};
