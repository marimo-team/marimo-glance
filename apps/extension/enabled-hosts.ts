import { browser } from "wxt/browser";
import { type BuiltInSurface, isKnownOrigin, OPT_IN_ORIGINS } from "./hosts";
import { serialized } from "./serialized";

const STORAGE_KEY = "enabledHosts";

/** The platforms a self-hosted instance can be, named after the surface whose host serves it. */
export type Flavor = Extract<BuiltInSurface, "github" | "gitlab">;

export const FLAVORS: readonly Flavor[] = ["github", "gitlab"];

export const FLAVOR_LABELS: Record<Flavor, string> = {
  github: "GitHub",
  gitlab: "GitLab",
};

type EnabledHosts = Record<string, Flavor>;

/** The match pattern for an origin, for both permissions and registration. */
export function originPattern(origin: string): string {
  return `${origin}/*`;
}

function isFlavor(value: unknown): value is Flavor {
  return FLAVORS.includes(value as Flavor);
}

/** Whether `value` is exactly an origin, the only shape a stored key may take. */
function isOrigin(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}

/** The stored instances, dropping any entry not in the stored shape. */
async function readStored(): Promise<EnabledHosts> {
  const stored: unknown = (await browser.storage.local.get(STORAGE_KEY))[STORAGE_KEY];
  if (typeof stored !== "object" || stored === null) return {};
  return Object.fromEntries(
    Object.entries(stored).filter(
      (entry): entry is [string, Flavor] => isOrigin(entry[0]) && isFlavor(entry[1]),
    ),
  );
}

export async function isGranted(origin: string): Promise<boolean> {
  return browser.permissions.contains({ origins: [originPattern(origin)] });
}

/**
 * The origins enabled beyond the built-in sites: granted self-hosted instances
 * and opt-in sites. The permission is the trust, so a stored entry without one
 * is ignored, but kept, since its permission prompt may still be open. A known
 * origin is never self-hosted: a second registration would start two runtimes
 * on one page.
 */
export async function enabledOrigins(): Promise<string[]> {
  const selfHosted = Object.keys(await readStored()).filter((origin) => !isKnownOrigin(origin));
  const candidates = [...selfHosted, ...OPT_IN_ORIGINS];
  const grants = await Promise.all(candidates.map(isGranted));
  return candidates.filter((_, index) => grants[index]);
}

/** Report changes to the stored instances, from any extension context. Returns the unsubscribe. */
export function watchEnabledHosts(onChange: () => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area === "local" && STORAGE_KEY in changes) onChange();
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/**
 * The flavor stored for an origin. Skips the permission check because content
 * scripts cannot call the permissions API, and running there implies the grant.
 */
export async function storedFlavor(origin: string): Promise<Flavor | null> {
  const stored = await readStored();
  return stored[origin] ?? null;
}

/** A change to the stored instances, sent from the popup for the background script to apply. */
type EnabledHostChange =
  | { type: "save-enabled-host"; origin: string; flavor: Flavor }
  | { type: "forget-enabled-host"; origin: string };

function isEnabledHostChange(message: unknown): message is EnabledHostChange {
  if (typeof message !== "object" || message === null) return false;
  const { type, origin, flavor } = message as Record<string, unknown>;
  if (!isOrigin(origin)) return false;
  if (type === "forget-enabled-host") return true;
  return type === "save-enabled-host" && isFlavor(flavor);
}

/**
 * Ask the background script to apply a change. Sent rather than written here
 * because the browser's permission prompt can close the popup between a read
 * and its write, so the background script is the only writer.
 */
export async function sendEnabledHostChange(change: EnabledHostChange): Promise<void> {
  try {
    await browser.runtime.sendMessage(change);
  } catch (error) {
    console.error("[marimo-glance] failed to send an enabled-host change", error);
  }
}

/** Apply the popup's changes, in the order they were sent. */
export function applyEnabledHostChanges(): void {
  browser.runtime.onMessage.addListener((message: unknown) => {
    if (!isEnabledHostChange(message)) return undefined;
    const write =
      message.type === "save-enabled-host"
        ? saveEnabledHost(message.origin, message.flavor)
        : forgetEnabledHostsFor([originPattern(message.origin)]);
    return write.catch((error: unknown) => {
      console.error("[marimo-glance] failed to apply an enabled-host change", error);
    });
  });
}

/**
 * Apply `change`, which returns its input untouched when there is nothing to
 * write. Serialized because each write reads the stored map first.
 */
const updateStored = serialized(async (change: (hosts: EnabledHosts) => EnabledHosts) => {
  const stored = await readStored();
  const next = change(stored);
  if (next !== stored) await browser.storage.local.set({ [STORAGE_KEY]: next });
});

function saveEnabledHost(origin: string, flavor: Flavor): Promise<void> {
  return updateStored((hosts) => ({ ...hosts, [origin]: flavor }));
}

/** Forget the instances behind these match patterns, e.g. ones whose permission was revoked. */
export function forgetEnabledHostsFor(patterns: string[]): Promise<void> {
  return updateStored((hosts) => {
    const kept = Object.entries(hosts).filter(
      ([origin]) => !patterns.includes(originPattern(origin)),
    );
    return kept.length === Object.keys(hosts).length ? hosts : Object.fromEntries(kept);
  });
}
