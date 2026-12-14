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
  /** Milliseconds to wait before each retry of a failed `canImport`. */
  retryDelaysMs?: readonly number[];
}

const RETRY_DELAYS_MS = [2_000, 10_000];

/** Keeps the molab pill in step with the notebook the page shows, and with dismissals made elsewhere. */
export function createLinkOut(link: NotebookLink, options: LinkOutOptions): Controller {
  const { dismissals, retryDelaysMs = RETRY_DELAYS_MS } = options;

  let pill: { sourceUrl: string; view: LinkOutPill } | null = null;
  // The notebook being looked up or already settled, so mutation ticks do not
  // re-read the store. Compared by identity: a superseded pass for the same
  // notebook must drop its result.
  let claim: { sourceUrl: string } | null = null;

  function hidePill(): void {
    pill?.view.dispose();
    pill = null;
  }

  function reset(): void {
    hidePill();
    claim = null;
  }

  async function reconcile(): Promise<void> {
    // The page removed the pill, e.g. by re-rendering `body`.
    if (pill && !pill.view.isConnected) reset();

    const sourceUrl = link.sourceUrl(new URL(window.location.href));
    if (sourceUrl === null) {
      reset();
      return;
    }
    if (sourceUrl === claim?.sourceUrl) return;
    // A pill for this notebook stays up while a store change is re-checked.
    if (pill?.sourceUrl !== sourceUrl) hidePill();

    const mine = { sourceUrl };
    claim = mine;
    const notebook = { sourceUrl, site: window.location.hostname };
    const isCurrent = () =>
      claim === mine && link.sourceUrl(new URL(window.location.href)) === sourceUrl;
    const offered = await isOffered(notebook, isCurrent);
    if (claim !== mine) return;
    // A soft navigation landed during the lookup, before the observer saw it.
    if (link.sourceUrl(new URL(window.location.href)) !== sourceUrl) {
      claim = null;
      return reconcile();
    }

    if (!offered) hidePill();
    else if (!pill) showPill(notebook);
  }

  /**
   * Dismissals first, so a hidden notebook never costs a `canImport` check.
   * Gives up early once the pass is superseded; the caller then drops it.
   */
  async function isOffered(notebook: LinkedNotebook, isCurrent: () => boolean): Promise<boolean> {
    const dismissed = await dismissals.isDismissed(notebook).catch((error: unknown) => {
      // Storage is unreadable, typically because the extension was reloaded.
      // Stay hidden rather than resurface a pill the viewer may have hidden.
      console.error("[marimo-glance] failed to read molab pill dismissals", error);
      return true;
    });
    if (dismissed) return false;
    if (!link.canImport) return true;

    // A failed check says nothing about the notebook, e.g. a rate limit, so it
    // is retried a few times while the notebook stays on screen.
    for (const delay of [0, ...retryDelaysMs]) {
      if (delay > 0) await sleep(delay);
      if (!isCurrent()) return false;
      try {
        return await link.canImport(notebook.sourceUrl);
      } catch (error: unknown) {
        console.error("[marimo-glance] failed to check whether molab can import", error);
      }
    }
    return false;
  }

  function showPill(notebook: LinkedNotebook): void {
    const hide = (dismissal: Dismissal) => {
      // The claim stays, so the pill stays down until the store reports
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
        claim = null;
        trigger();
      }),
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
