/** Sends this tab to `url`. A module of its own, so tests can see where a click goes. */
export function openPage(url: string): void {
  if (typeof window !== "undefined") window.location.assign(url);
}
