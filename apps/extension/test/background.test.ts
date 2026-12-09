import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import background from "@/entrypoints/background";
import { grantOrigins, permissionEvents, stubScriptRegistry } from "./browser-stubs";

const COLAB = "https://colab.research.google.com/*";
const SELF_HOSTED = "https://git.example.com";

let registry: ReturnType<typeof stubScriptRegistry>;
let events: ReturnType<typeof permissionEvents>;

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  registry = stubScriptRegistry();
  vi.spyOn(fakeBrowser.tabs, "query").mockResolvedValue([]);
  events = permissionEvents();
});

describe("background", () => {
  // Turning the extension off and on starts the background with no event of its own.
  it("registers what is already enabled as soon as it starts", async () => {
    grantOrigins(COLAB);

    background.main();

    await vi.waitFor(() => expect(registry.matches()).toEqual([COLAB]));
  });

  // The popup's two writes, the grant and the platform, can land in either order.
  it("starts a self-hosted instance when its platform is saved before the grant", async () => {
    grantOrigins();
    background.main();
    await fakeBrowser.runtime.sendMessage({
      type: "save-enabled-host",
      origin: SELF_HOSTED,
      flavor: "gitlab",
    });

    grantOrigins(`${SELF_HOSTED}/*`);
    events.added({ origins: [`${SELF_HOSTED}/*`] });

    await vi.waitFor(() => expect(registry.matches()).toEqual([`${SELF_HOSTED}/*`]));
  });

  it("starts a self-hosted instance when the grant lands before its platform", async () => {
    grantOrigins(`${SELF_HOSTED}/*`);
    background.main();
    events.added({ origins: [`${SELF_HOSTED}/*`] });

    await fakeBrowser.runtime.sendMessage({
      type: "save-enabled-host",
      origin: SELF_HOSTED,
      flavor: "gitlab",
    });

    await vi.waitFor(() => expect(registry.matches()).toEqual([`${SELF_HOSTED}/*`]));
  });

  it("forgets a self-hosted instance whose permission is revoked, and unregisters it", async () => {
    await fakeBrowser.storage.local.set({ enabledHosts: { [SELF_HOSTED]: "gitlab" } });
    grantOrigins(`${SELF_HOSTED}/*`);
    background.main();
    await vi.waitFor(() => expect(registry.matches()).toEqual([`${SELF_HOSTED}/*`]));

    grantOrigins();
    events.removed({ origins: [`${SELF_HOSTED}/*`] });

    await vi.waitFor(async () => {
      expect(await fakeBrowser.storage.local.get("enabledHosts")).toEqual({ enabledHosts: {} });
      expect(registry.matches()).toEqual([]);
    });
  });

  // The popup's Disable and the browser's site settings both end in this event.
  it("tells open tabs when an origin is revoked, so running pages stop", async () => {
    grantOrigins(COLAB);
    background.main();
    vi.mocked(fakeBrowser.tabs.query).mockResolvedValue([{ id: 3 }] as never);
    const sent = vi.spyOn(fakeBrowser.tabs, "sendMessage").mockResolvedValue(undefined);

    grantOrigins();
    events.removed({ origins: [COLAB] });

    await vi.waitFor(() =>
      expect(sent).toHaveBeenCalledWith(3, { type: "origins-revoked", origins: [COLAB] }),
    );
  });
});
