import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { announceRevoked, watchRevoked } from "@/revocations";

const COLAB = "https://colab.research.google.com";

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
});

describe("announceRevoked", () => {
  it("tells every open tab, even when some have no script to answer", async () => {
    vi.spyOn(fakeBrowser.tabs, "query").mockResolvedValue([{ id: 1 }, { id: 2 }] as never);
    const sent = vi
      .spyOn(fakeBrowser.tabs, "sendMessage")
      .mockRejectedValueOnce(new Error("Could not establish connection"))
      .mockResolvedValue(undefined);

    await announceRevoked([`${COLAB}/*`]);

    const message = { type: "origins-revoked", origins: [`${COLAB}/*`] };
    expect(sent.mock.calls).toEqual([
      [1, message],
      [2, message],
    ]);
  });
});

describe("watchRevoked", () => {
  it("fires only for its own origin, until unsubscribed", async () => {
    const onRevoked = vi.fn();
    const unsubscribe = watchRevoked(COLAB, onRevoked);
    const deliver = (message: unknown) => fakeBrowser.runtime.onMessage.trigger(message, {});

    await deliver({ type: "origins-revoked", origins: ["https://git.example.com/*"] });
    await deliver({ type: "origins-revoked", origins: "nope" });
    await deliver({ type: "save-enabled-host", origin: COLAB, flavor: "github" });
    expect(onRevoked).not.toHaveBeenCalled();

    await deliver({ type: "origins-revoked", origins: [`${COLAB}/*`] });
    expect(onRevoked).toHaveBeenCalledTimes(1);

    unsubscribe();
    await deliver({ type: "origins-revoked", origins: [`${COLAB}/*`] });
    expect(onRevoked).toHaveBeenCalledTimes(1);
  });
});
