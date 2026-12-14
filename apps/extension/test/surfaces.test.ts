import { githubHost } from "@marimo/host-github";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { linkedNotebook, resolvePage } from "@/surfaces";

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

describe("linkedNotebook", () => {
  it("names the notebook a known site offers, as its pill keys a dismissal", () => {
    expect(linkedNotebook(new URL("https://github.com/o/r/blob/main/nb.ipynb?plain=1"))).toEqual({
      sourceUrl: "https://github.com/o/r/blob/main/nb.ipynb",
      site: "github.com",
    });
  });

  it("has none on a page without a notebook, or a site without links", () => {
    expect(linkedNotebook(new URL("https://github.com/o/r"))).toBeNull();
    expect(linkedNotebook(new URL("https://gitlab.com/o/r/-/blob/main/nb.ipynb"))).toBeNull();
    expect(linkedNotebook(new URL("https://git.example.com/o/r/blob/main/nb.ipynb"))).toBeNull();
  });
});
