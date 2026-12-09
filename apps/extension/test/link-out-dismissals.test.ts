import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { linkOutDismissals } from "@/link-out-dismissals";

const NOTEBOOK = "https://github.com/o/r/blob/main/a.ipynb";
const OTHER = "https://github.com/o/r/blob/main/b.ipynb";

beforeEach(() => {
  fakeBrowser.reset();
});

describe("linkOutDismissals", () => {
  it("hides one notebook without hiding its site", async () => {
    await linkOutDismissals.dismiss({ scope: "notebook", sourceUrl: NOTEBOOK });

    expect(await linkOutDismissals.isDismissed({ sourceUrl: NOTEBOOK, site: "github.com" })).toBe(
      true,
    );
    expect(await linkOutDismissals.isDismissed({ sourceUrl: OTHER, site: "github.com" })).toBe(
      false,
    );
  });

  it("hides every notebook on a site, and only that site", async () => {
    await linkOutDismissals.dismiss({ scope: "site", site: "github.com" });

    expect(await linkOutDismissals.isDismissed({ sourceUrl: OTHER, site: "github.com" })).toBe(
      true,
    );
    expect(
      await linkOutDismissals.isDismissed({
        sourceUrl: "https://colab.research.google.com/github/o/r/blob/main/a.ipynb",
        site: "colab.research.google.com",
      }),
    ).toBe(false);
  });

  it("keeps both of two hides that overlap, e.g. from two tabs", async () => {
    await Promise.all([
      linkOutDismissals.dismiss({ scope: "notebook", sourceUrl: NOTEBOOK }),
      linkOutDismissals.dismiss({ scope: "notebook", sourceUrl: OTHER }),
    ]);

    expect(await linkOutDismissals.isDismissed({ sourceUrl: NOTEBOOK, site: "x" })).toBe(true);
    expect(await linkOutDismissals.isDismissed({ sourceUrl: OTHER, site: "x" })).toBe(true);
  });

  it("restores one site without undoing an overlapping hide of another", async () => {
    await linkOutDismissals.dismiss({ scope: "site", site: "github.com" });

    await Promise.all([
      linkOutDismissals.restore({ scope: "site", site: "github.com" }),
      linkOutDismissals.dismiss({ scope: "site", site: "colab.research.google.com" }),
    ]);

    expect(await linkOutDismissals.has({ scope: "site", site: "github.com" })).toBe(false);
    expect(await linkOutDismissals.has({ scope: "site", site: "colab.research.google.com" })).toBe(
      true,
    );
  });

  it("restores one notebook, and tells its own hide apart from its site's", async () => {
    await linkOutDismissals.dismiss({ scope: "notebook", sourceUrl: NOTEBOOK });
    expect(await linkOutDismissals.has({ scope: "notebook", sourceUrl: NOTEBOOK })).toBe(true);
    expect(await linkOutDismissals.has({ scope: "site", site: "github.com" })).toBe(false);

    await linkOutDismissals.restore({ scope: "notebook", sourceUrl: NOTEBOOK });

    expect(await linkOutDismissals.isDismissed({ sourceUrl: NOTEBOOK, site: "github.com" })).toBe(
      false,
    );
  });

  it("reads a malformed stored value as not hidden", async () => {
    await fakeBrowser.storage.local.set({ "dismissedSite:github.com": "yes" });

    expect(await linkOutDismissals.isDismissed({ sourceUrl: OTHER, site: "github.com" })).toBe(
      false,
    );
  });

  it("restores a hidden site", async () => {
    await linkOutDismissals.dismiss({ scope: "site", site: "github.com" });
    expect(await linkOutDismissals.has({ scope: "site", site: "github.com" })).toBe(true);

    await linkOutDismissals.restore({ scope: "site", site: "github.com" });

    expect(await linkOutDismissals.has({ scope: "site", site: "github.com" })).toBe(false);
  });

  it("reports dismissal changes until unsubscribed, ignoring unrelated keys", async () => {
    const onChange = vi.fn();
    const unsubscribe = linkOutDismissals.subscribe(onChange);

    await fakeBrowser.storage.local.set({ enabledHosts: {} });
    expect(onChange).not.toHaveBeenCalled();

    await linkOutDismissals.dismiss({ scope: "site", site: "github.com" });
    expect(onChange).toHaveBeenCalledTimes(1);

    unsubscribe();
    await linkOutDismissals.restore({ scope: "site", site: "github.com" });
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
