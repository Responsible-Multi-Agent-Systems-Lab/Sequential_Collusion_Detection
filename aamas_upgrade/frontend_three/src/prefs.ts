export const AUTO_OPEN_KEY = "auction-desk.results.autoOpen";

// Storage can be blocked (a private window, cleared site data), so every access is guarded and the page works without it.
export function readAutoOpen(): boolean {
  try {
    return localStorage.getItem(AUTO_OPEN_KEY) !== "0";
  } catch {
    return true;
  }
}

export function writeAutoOpen(on: boolean): void {
  try {
    localStorage.setItem(AUTO_OPEN_KEY, on ? "1" : "0");
  } catch {
    // the choice then lasts only until the page is reloaded
  }
}
