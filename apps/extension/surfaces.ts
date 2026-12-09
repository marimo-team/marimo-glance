import type { LinkedNotebook } from "@marimo/extension-runtime";
import { colabNotebookLink } from "@marimo/host-colab";
import { githubHost, githubNotebookLink } from "@marimo/host-github";
import { gitlabHost } from "@marimo/host-gitlab";
import type { Host, NotebookLink } from "@marimo/notebook-core";
import { storedFlavor } from "./enabled-hosts";
import { builtInSite, optInSite, type Surface } from "./hosts";

/** What runs on a page: a host renders marimo notebooks, a link offers Jupyter ones to molab. */
type SurfaceConfig = { host: Host; link?: NotebookLink } | { host?: undefined; link: NotebookLink };

// Typed by `Surface`, so a site added to hosts.ts without an entry here is a
// type error rather than a page that silently does nothing.
const KNOWN_SURFACES = {
  github: { host: githubHost, link: githubNotebookLink },
  gist: { host: githubHost },
  gitlab: { host: gitlabHost },
  colab: { link: colabNotebookLink },
} satisfies Record<Surface, SurfaceConfig>;

/**
 * What to run on this page, and the surface that names it in provenance refs.
 * Fixed for the script's lifetime, since every origin is its own page load.
 */
export async function resolvePage(
  url: URL,
): Promise<{ surface: Surface; config: SurfaceConfig } | null> {
  const known = builtInSite(url) ?? optInSite(url);
  if (known) return { surface: known, config: KNOWN_SURFACES[known] };

  const flavor = await storedFlavor(url.origin);
  // Only the host applies: molab cannot fetch from a self-hosted instance.
  return flavor ? { surface: flavor, config: { host: KNOWN_SURFACES[flavor].host } } : null;
}

/** The notebook a known site's page offers to molab, keyed as its content script keys a dismissal. */
export function linkedNotebook(url: URL): LinkedNotebook | null {
  const known = builtInSite(url) ?? optInSite(url);
  if (!known) return null;
  const config: SurfaceConfig = KNOWN_SURFACES[known];
  const sourceUrl = config.link?.sourceUrl(url) ?? null;
  return sourceUrl === null ? null : { sourceUrl, site: url.hostname };
}
