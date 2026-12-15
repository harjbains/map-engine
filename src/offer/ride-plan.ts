import type { Destination } from "../ported-map/lib/geocoding";

/** One accepted ride as navigation stops: pickup (A) and, when it could be placed, drop-off (B). */
export type RideStops = { offerId: string; pickup: Destination; destination: Destination | null };

/**
 * Beta: the rides being driven. `current` is the ride under way (heading to A, then to B);
 * rides accepted during it wait in `queue` and start when its B is reached.
 */
export type RidePlan = { current: RideStops | null; phase: "toA" | "toB"; queue: RideStops[] };

export const EMPTY_RIDE_PLAN: RidePlan = { current: null, phase: "toA", queue: [] };
/** Within this distance of A (or B) the route moves on to the next stop. */
export const RIDE_ARRIVAL_METRES = 100;
export const RIDE_DESTINATION_SUFFIX = "-ride-destination";

export type RideAction =
  | { type: "toA"; stops: RideStops }
  | { type: "toB"; destination: Destination }
  | { type: "finished" };

function metresBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const lat = ((a.latitude + b.latitude) / 2) * Math.PI / 180;
  const x = (a.longitude - b.longitude) * Math.cos(lat) * 111_320;
  const y = (a.latitude - b.latitude) * 110_574;
  return Math.hypot(x, y);
}

/** Stops for a ride, with the drop-off id marked so its pin shows B. */
export function rideStops(offerId: string, pickup: Destination, destination: Destination | null): RideStops {
  return { offerId, pickup, destination: destination ? { ...destination, id: `${destination.id}${RIDE_DESTINATION_SUFFIX}` } : null };
}

/**
 * An accepted ride. With nothing under way (and the phone not saying it came mid-trip) it starts now;
 * otherwise it is queued behind the current ride. The same ride accepted twice is ignored.
 */
export function acceptRide(plan: RidePlan, stops: RideStops, duringTrip = false): { plan: RidePlan; action: RideAction | null } {
  if (plan.current?.offerId === stops.offerId || plan.queue.some((ride) => ride.offerId === stops.offerId)) return { plan, action: null };
  if (plan.current || duringTrip) return { plan: { ...plan, queue: [...plan.queue, stops] }, action: null };
  return { plan: { current: stops, phase: "toA", queue: plan.queue }, action: { type: "toA", stops } };
}

/** Navigate to A pressed by hand: this ride starts now (and leaves the queue if it was waiting). */
export function startRideNow(plan: RidePlan, stops: RideStops): { plan: RidePlan; action: RideAction } {
  return { plan: { current: stops, phase: "toA", queue: plan.queue.filter((ride) => ride.offerId !== stops.offerId) }, action: { type: "toA", stops } };
}

/** Picked up (or A → B tapped): on to B. */
export function pickedUp(plan: RidePlan): { plan: RidePlan; action: RideAction | null } {
  if (!plan.current || plan.phase !== "toA" || !plan.current.destination) return { plan, action: null };
  return { plan: { ...plan, phase: "toB" }, action: { type: "toB", destination: plan.current.destination } };
}

/** Dropped off: the next queued ride starts, or the plan is finished. */
export function droppedOff(plan: RidePlan): { plan: RidePlan; action: RideAction | null } {
  if (!plan.current) return { plan, action: null };
  const [next, ...rest] = plan.queue;
  if (next) return { plan: { current: next, phase: "toA", queue: rest }, action: { type: "toA", stops: next } };
  return { plan: { ...EMPTY_RIDE_PLAN }, action: { type: "finished" } };
}

/** Each GPS fix: arriving within 100 m of A moves on to B; arriving at B starts the next queued ride. */
export function rideOnPosition(plan: RidePlan, position: { latitude: number; longitude: number }, arrivalMetres = RIDE_ARRIVAL_METRES) {
  const ride = plan.current;
  if (!ride) return { plan, action: null };
  if (plan.phase === "toA" && ride.destination && metresBetween(position, ride.pickup) <= arrivalMetres) return pickedUp(plan);
  if (plan.phase === "toB" && ride.destination && metresBetween(position, ride.destination) <= arrivalMetres) return droppedOff(plan);
  return { plan, action: null };
}

/** True when this route destination belongs to the plan (so choosing it doesn't cancel the plan). */
export function isPlanStop(plan: RidePlan, destinationId: string) {
  const rides = [plan.current, ...plan.queue].filter(Boolean) as RideStops[];
  return rides.some((ride) => ride.pickup.id === destinationId || ride.destination?.id === destinationId);
}

const STORAGE_KEY = "map-engine-ride-plan-v1";
const STORAGE_MAX_AGE_MS = 4 * 60 * 60_000;

/** Kept across a page refresh (for up to 4 hours) so a reload mid-ride doesn't lose the plan. */
export function saveRidePlan(plan: RidePlan) {
  try {
    if (!plan.current && plan.queue.length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), plan }));
  } catch { /* storage is optional */ }
}

export function loadRidePlan(): RidePlan {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY_RIDE_PLAN };
    const saved = JSON.parse(raw) as { savedAt: number; plan: RidePlan };
    if (Date.now() - saved.savedAt > STORAGE_MAX_AGE_MS || !saved.plan) return { ...EMPTY_RIDE_PLAN };
    return { current: saved.plan.current ?? null, phase: saved.plan.phase === "toB" ? "toB" : "toA", queue: Array.isArray(saved.plan.queue) ? saved.plan.queue : [] };
  } catch {
    return { ...EMPTY_RIDE_PLAN };
  }
}
