import { molabUrl, type NotebookLink } from "@marimo/notebook-core";
import { type Controller, type ControllerOptions, createController } from "./controller.js";
import { type LinkOutPill, mountLinkOutPill } from "./link-out-pill.js";

/** A notebook the pill is offered for, and the site (page hostname) showing it. */
export interface LinkedNotebook {
  sourceUrl: string;
  site: string;
}

/** What the viewer chose to hide: one notebook, or every notebook on a site. */
export type Dismissal = { scope: "notebook"; sourceUrl: string } | { scope: "site"; site: string };

/**
 * Remembers what the viewer waved away. Injected because persistence is the
 * extension's concern (`storage`), not the runtime's.
 */
export interface DismissalStore {
  isDismissed(notebook: LinkedNotebook): Promise<boolean>;
  dismiss(dismissal: Dismissal): Promise<void>;
  /** Report changes made anywhere, e.g. another tab or the popup restoring a site. */
  subscribe(onChange: () => void): () => void;
}

export interface LinkOutOptions extends Pick<ControllerOptions, "schedule"> {
  dismissals: DismissalStore;
}

/** Keeps the molab pill in step with the notebook the page shows, and with dismissals made elsewhere. */
export function createLinkOut(link: NotebookLink, options: LinkOutOptions): Controller {
  const { dismissals } = options;

  let pill: { sourceUrl: string; view: LinkOutPill } | null = null;
  // Not re-read on every mutation tick: `settledFor` has its dismissal applied,
  // `lookup` is being read (see `ControllerOptions.reset` for the claim rule).
  // An object, not the URL, so a superseded lookup for the same URL cannot pass
  // as its replacement.
  let settledFor: string | null = null;
  let lookup: { sourceUrl: string } | null = null;

  function hidePill(): void {
    pill?.view.dispose();
    pill = null;
  }

  function reset(): void {
    hidePill();
    settledFor = null;
    lookup = null;
  }

  async function reconcile(): Promise<void> {
    // The page removed the pill, e.g. by re-rendering `body`.
    if (pill && !pill.view.isConnected) {
      hidePill();
      settledFor = null;
    }

    const sourceUrl = link.sourceUrl(new URL(window.location.href));
    if (sourceUrl === null) {
      reset();
      return;
    }
    if (sourceUrl === settledFor || sourceUrl === lookup?.sourceUrl) return;
    // A pill for this notebook stays up while a store change is re-checked.
    if (pill?.sourceUrl !== sourceUrl) hidePill();

    const notebook = { sourceUrl, site: window.location.hostname };
    const claim = { sourceUrl };
    lookup = claim;
    // Any settled notebook is another one; returning to it mid-lookup must look again.
    settledFor = null;
    const offered = await isOffered(notebook);
    if (lookup !== claim) return;
    lookup = null;
    // A soft navigation landed during the lookup, before the observer saw it.
    if (link.sourceUrl(new URL(window.location.href)) !== sourceUrl) return reconcile();
    settledFor = sourceUrl;

    if (!offered) hidePill();
    else if (!pill) showPill(notebook);
  }

  /** Dismissals first, so a hidden notebook never costs a `canImport` check. */
  async function isOffered(notebook: LinkedNotebook): Promise<boolean> {
    const dismissed = await dismissals.isDismissed(notebook).catch((error: unknown) => {
      // Storage is unreadable, typically because the extension was reloaded.
      // Stay hidden rather than resurface a pill the viewer may have hidden.
      console.error("[marimo-glance] failed to read molab pill dismissals", error);
      return true;
    });
    if (dismissed) return false;
    if (!link.canImport) return true;
    return link.canImport(notebook.sourceUrl).catch((error: unknown) => {
      console.error("[marimo-glance] failed to check whether molab can import", error);
      return false;
    });
  }

  function showPill(notebook: LinkedNotebook): void {
    const hide = (dismissal: Dismissal) => {
      // `settledFor` stays set, so the pill stays down until the store reports
      // the write and the re-check confirms it.
      hidePill();
      dismissals.dismiss(dismissal).catch((error: unknown) => {
        console.error("[marimo-glance] failed to save molab pill dismissal", error);
      });
    };

    pill = {
      sourceUrl: notebook.sourceUrl,
      view: mountLinkOutPill({
        href: molabUrl(notebook.sourceUrl),
        site: notebook.site,
        onHideNotebook: () => hide({ scope: "notebook", sourceUrl: notebook.sourceUrl }),
        onHideSite: () => hide({ scope: "site", site: notebook.site }),
      }),
    };
  }

  return createController({
    reconcile,
    reset,
    schedule: options.schedule,
    watch: (trigger) =>
      dismissals.subscribe(() => {
        // A lookup in flight may have read the store before this change.
        settledFor = null;
        lookup = null;
        trigger();
      }),
  });
}
