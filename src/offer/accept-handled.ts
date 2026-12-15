const KEY = "map-engine-accepted-handled-v1";
/** Accepts older than this (e.g. the last offer reloaded after a refresh) never start navigation. */
const MAX_AGE_MS = 5 * 60_000;

function read(): string[] {
  try { const list = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(list) ? list : []; } catch { return []; }
}

/** True for an accept seen in the last 5 minutes that hasn't already started (or queued) a ride. */
export function acceptIsFresh(offerId: string, acceptedAt: string, now = Date.now()) {
  const at = Date.parse(acceptedAt);
  return Number.isFinite(at) && now - at <= MAX_AGE_MS && !read().includes(offerId);
}

export function markAcceptHandled(offerId: string) {
  try { localStorage.setItem(KEY, JSON.stringify([...read().filter((id) => id !== offerId), offerId].slice(-30))); } catch { /* optional */ }
}
