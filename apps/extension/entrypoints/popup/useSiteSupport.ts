import { watchEnabledHosts } from "@/enabled-hosts";
import { readActiveTabSupport, type SiteSupport } from "./site-support";

/**
 * The active tab's `SiteSupport`. Starts as `checking` rather than
 * `unsupported` so the popup never shows a verdict it has to take back.
 */
export function useSiteSupport(): {
  support: SiteSupport;
  refresh: () => void;
} {
  const [support, setSupport] = useState<SiteSupport>({ kind: "checking" });
  const latestRequest = useRef(0);

  const refresh = useCallback(() => {
    const request = ++latestRequest.current;
    void readActiveTabSupport()
      .catch((error: unknown): SiteSupport => {
        console.error("[marimo-glance] failed to read the active tab's site", error);
        return { kind: "unsupported", origin: null };
      })
      .then((result) => {
        if (request === latestRequest.current) setSupport(result);
      });
  }, []);

  useEffect(() => {
    refresh();
    // The background script saves a self-hosted instance after the popup's own
    // refresh may already have run.
    return watchEnabledHosts(refresh);
  }, [refresh]);

  return { support, refresh };
}
