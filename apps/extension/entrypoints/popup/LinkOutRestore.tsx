import type { Dismissal } from "@marimo/extension-runtime";
import { Button } from "@/components/ui/button";
import { linkOutDismissals } from "@/link-out-dismissals";

/**
 * The way back from hiding the molab pill: without it either choice would be
 * permanent. A site-wide hide is offered first, since restoring only the
 * notebook would not bring the pill back. Open tabs pick up the restore
 * through the store, so the pill returns without a reload.
 */
export default function LinkOutRestore({
  site,
  sourceUrl,
}: {
  site: string;
  sourceUrl: string | null;
}) {
  const [hidden, setHidden] = useState<Dismissal | null>(null);

  useEffect(() => {
    hiddenBy(site, sourceUrl)
      .then(setHidden)
      .catch((error: unknown) => {
        console.error("[marimo-glance] failed to read molab pill dismissals", error);
      });
  }, [site, sourceUrl]);

  if (!hidden) return null;

  return (
    <div className="flex items-center justify-between gap-2 border-t border-primary/20 pt-1.5">
      <span className="text-muted-foreground">
        {hidden.scope === "site"
          ? "molab button hidden here"
          : "molab button hidden on this notebook"}
      </span>
      <Button
        variant="ghost"
        size="xs"
        onClick={() => {
          linkOutDismissals
            .restore(hidden)
            .then(() => hiddenBy(site, sourceUrl))
            .then(setHidden)
            .catch((error: unknown) => {
              console.error("[marimo-glance] failed to restore the molab pill", error);
            });
        }}
      >
        Show again
      </Button>
    </div>
  );
}

async function hiddenBy(site: string, sourceUrl: string | null): Promise<Dismissal | null> {
  const candidates: Dismissal[] = [{ scope: "site", site }];
  if (sourceUrl !== null) candidates.push({ scope: "notebook", sourceUrl });
  for (const dismissal of candidates) {
    if (await linkOutDismissals.has(dismissal)) return dismissal;
  }
  return null;
}
