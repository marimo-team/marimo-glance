import { browser } from "wxt/browser";
import { applyEnabledHostChanges, forgetEnabledHostsFor, watchEnabledHosts } from "@/enabled-hosts";
import { syncRegistrations } from "@/registrations";
import { announceRevoked } from "@/revocations";

/** Re-syncs registrations whenever the granted permissions or the stored instances change. */
export default defineBackground(() => {
  const sync = () => {
    syncRegistrations().catch((error: unknown) => {
      console.error("[marimo-glance] failed to sync content-script registrations", error);
    });
  };

  // Registrations last one session, and the background restarts without an
  // event of its own, e.g. when the extension is turned off and on again.
  sync();
  // An MV3 worker only starts for an event it listens to.
  browser.runtime.onStartup.addListener(sync);
  browser.runtime.onInstalled.addListener(sync);
  browser.permissions.onAdded.addListener(sync);
  // Also covers a permission revoked from browser settings.
  browser.permissions.onRemoved.addListener(({ origins = [] }) => {
    announceRevoked(origins).catch((error: unknown) => {
      console.error("[marimo-glance] failed to stop pages on revoked origins", error);
    });
    forgetEnabledHostsFor(origins)
      .catch((error: unknown) => {
        console.error("[marimo-glance] failed to forget revoked instances", error);
      })
      .finally(sync);
  });
  applyEnabledHostChanges();
  // Re-enabling an origin that is already granted fires no permission event.
  watchEnabledHosts(sync);
});
