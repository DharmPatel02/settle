// Browser storage can be missing or throw (private windows, blocked site data), so every
// access goes through here and falls back to defaults instead of breaking the page.
export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not persisted; the value still lives in React state for this visit.
  }
}
