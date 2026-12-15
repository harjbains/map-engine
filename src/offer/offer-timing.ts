/**
 * Per-offer timings on this screen, so we can see where the time goes between
 * the phone reading a card and the route on the map. Times are this device's
 * clock (ms since epoch); capturedAt is the phone's clock and receivedAt the
 * database's, so cross-device gaps include any clock difference.
 *
 * Only offers that arrived live (Realtime INSERT) are recorded and saved.
 */
export type OfferTimingKey = "arrived" | "shown" | "pinsShown" | "lineShown" | "routeShown" | "routeFailed";

export type OfferTiming = {
  offerId: string;
  capturedAt: string | null;
  receivedAt: string | null;
  marks: Partial<Record<OfferTimingKey, number>>;
};

type Sender = (timing: OfferTiming) => Promise<unknown> | unknown;

const STORAGE_KEY = "map-engine-offer-timings-v1";
const KEEP = 30;
const pending = new Map<string, OfferTiming>();
let sender: Sender | null = null;

export function setOfferTimingSender(next: Sender | null) {
  sender = next;
}

/** Call from the Realtime INSERT handler: starts the record for a live offer. */
export function offerArrived(offerId: string, capturedAt: string | null, receivedAt: string | null, now = Date.now()) {
  if (pending.has(offerId)) return;
  pending.set(offerId, { offerId, capturedAt, receivedAt, marks: { arrived: now } });
}

/** Records the first time a step happens for a live offer; later repeats are ignored. */
export function markOffer(offerId: string, key: OfferTimingKey, now = Date.now()) {
  const timing = pending.get(offerId);
  if (!timing || timing.marks[key] !== undefined) return;
  timing.marks[key] = now;
  if (key === "routeShown" || key === "routeFailed") finish(offerId);
}

/** Gaps in ms for a saved timing, for reading the log. */
export function offerTimingGaps(timing: OfferTiming) {
  const m = timing.marks;
  const captured = timing.capturedAt ? Date.parse(timing.capturedAt) : NaN;
  const received = timing.receivedAt ? Date.parse(timing.receivedAt) : NaN;
  const gap = (from?: number, to?: number) => (from !== undefined && to !== undefined && Number.isFinite(from) && Number.isFinite(to) ? Math.round(to - from) : null);
  const end = m.routeShown ?? m.routeFailed;
  return {
    phoneToDatabase: gap(captured, received),
    databaseToScreen: gap(received, m.arrived),
    arrivedToShown: gap(m.arrived, m.shown),
    shownToPins: gap(m.shown, m.pinsShown),
    pinsToRoute: gap(m.pinsShown, end),
    arrivedToRoute: gap(m.arrived, end),
  };
}

export function loadOfferTimings(): OfferTiming[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function finish(offerId: string) {
  const timing = pending.get(offerId);
  if (!timing) return;
  pending.delete(offerId);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...loadOfferTimings(), timing].slice(-KEEP)));
  } catch {
    // Storage full or blocked: the database copy is enough.
  }
  try {
    void Promise.resolve(sender?.(timing)).catch(() => undefined);
  } catch {
    // Timing must never break the map.
  }
}
