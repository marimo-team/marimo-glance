import { beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { applyEnabledHostChanges } from "@/enabled-hosts";
import {
  disableKnownSite,
  disableSelfHosted,
  enableKnownSite,
  enableSelfHosted,
} from "@/entrypoints/popup/enable-host";
import { grantOrigins } from "./browser-stubs";

const SELF_HOSTED = "https://git.example.com";
const stored = async () => (await fakeBrowser.storage.local.get("enabledHosts")).enabledHosts;

let request: MockInstance<typeof fakeBrowser.permissions.request>;

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  grantOrigins();
  applyEnabledHostChanges();
  request = vi.spyOn(fakeBrowser.permissions, "request").mockResolvedValue(true);
});

// Firefox drops a permission request made after an `await` in the click handler.
describe("requesting inside the click", () => {
  it("enableKnownSite requests before awaiting anything", async () => {
    const done = enableKnownSite("https://colab.research.google.com");
    expect(request).toHaveBeenCalledWith({ origins: ["https://colab.research.google.com/*"] });
    await done;
  });

  it("enableSelfHosted requests, and sends the platform, before awaiting anything", async () => {
    const send = vi.spyOn(fakeBrowser.runtime, "sendMessage");

    const done = enableSelfHosted(SELF_HOSTED, "gitlab");

    expect(request).toHaveBeenCalledWith({ origins: [`${SELF_HOSTED}/*`] });
    expect(send).toHaveBeenCalledWith({
      type: "save-enabled-host",
      origin: SELF_HOSTED,
      flavor: "gitlab",
    });
    await done;
  });
});

describe("enableSelfHosted", () => {
  it("stores the platform when the user grants", async () => {
    await enableSelfHosted(SELF_HOSTED, "gitlab");

    await vi.waitFor(async () => expect(await stored()).toEqual({ [SELF_HOSTED]: "gitlab" }));
  });

  it("forgets the platform when the user declines", async () => {
    request.mockResolvedValue(false);

    await enableSelfHosted(SELF_HOSTED, "gitlab");

    expect(await stored()).toEqual({});
  });
});

describe("disabling", () => {
  it("forgets a self-hosted instance's platform and drops the permission", async () => {
    await fakeBrowser.storage.local.set({ enabledHosts: { [SELF_HOSTED]: "github" } });
    const removed = vi.spyOn(fakeBrowser.permissions, "remove").mockResolvedValue(true);

    await disableSelfHosted(SELF_HOSTED);

    expect(removed).toHaveBeenCalledWith({ origins: [`${SELF_HOSTED}/*`] });
    expect(await stored()).toEqual({});
  });

  it("drops only the permission for a known site", async () => {
    const removed = vi.spyOn(fakeBrowser.permissions, "remove").mockResolvedValue(true);
    const send = vi.spyOn(fakeBrowser.runtime, "sendMessage");

    await disableKnownSite("https://colab.research.google.com");

    expect(removed).toHaveBeenCalledWith({ origins: ["https://colab.research.google.com/*"] });
    expect(send).not.toHaveBeenCalled();
  });
});
