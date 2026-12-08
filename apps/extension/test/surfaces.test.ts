import { githubHost } from "@marimo/host-github";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { resolvePage } from "@/surfaces";

const page = (url: string) => resolvePage(new URL(url));

beforeEach(() => {
  fakeBrowser.reset();
});

describe("resolvePage", () => {
  it("gives a self-hosted instance its platform's host and no molab link", async () => {
    await fakeBrowser.storage.local.set({ enabledHosts: { "https://git.example.com": "github" } });

    expect(await page("https://git.example.com/o/r")).toEqual({
      surface: "github",
      config: { host: githubHost },
    });
  });

  it("runs nothing on an origin that is neither known nor enabled", async () => {
    expect(await page("https://example.com/")).toBeNull();
  });
});
