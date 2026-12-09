import { browser } from "wxt/browser";

export function watchLocalStorage(
  isWatched: (key: string) => boolean,
  onChange: () => void,
): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area === "local" && Object.keys(changes).some(isWatched)) onChange();
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
