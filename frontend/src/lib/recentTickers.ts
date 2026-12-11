const STORAGE_KEY = "finsight-recent-tickers";
const MAX_RECENT = 6;
const EMPTY_TICKERS: string[] = [];

const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cachedParsed: string[] = EMPTY_TICKERS;

function emitChange() {
  listeners.forEach((l) => l());
}

export function subscribeRecentTickers(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function getRecentTickersServerSnapshot(): string[] {
  return EMPTY_TICKERS;
}

export function getRecentTickers(): string[] {
  if (typeof window === "undefined") return EMPTY_TICKERS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedParsed;
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = EMPTY_TICKERS;
      return cachedParsed;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedParsed = EMPTY_TICKERS;
      return cachedParsed;
    }
    cachedParsed = parsed
      .filter((item): item is string => typeof item === "string" && /^[A-Z0-9.-]{1,10}$/.test(item))
      .slice(0, MAX_RECENT);
    return cachedParsed;
  } catch {
    cachedParsed = EMPTY_TICKERS;
    return cachedParsed;
  }
}

export function recordRecentTicker(ticker: string): string[] {
  if (typeof window === "undefined") return EMPTY_TICKERS;
  const cleaned = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.-]{1,10}$/.test(cleaned)) return getRecentTickers();
  const existing = getRecentTickers().filter((t) => t !== cleaned);
  const next = [cleaned, ...existing].slice(0, MAX_RECENT);
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(STORAGE_KEY, serialized);
    cachedRaw = serialized;
    cachedParsed = next;
    emitChange();
  } catch {
    // Ignore storage quota errors cleanly
  }
  return next;
}

export function clearRecentTickers(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    cachedRaw = null;
    cachedParsed = EMPTY_TICKERS;
    emitChange();
  } catch {
    // Ignore storage errors cleanly
  }
}
