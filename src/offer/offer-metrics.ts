import type { OfferSnapshot } from "./types.js";

/** Fare per mile and per hour across the whole job (pickup leg + trip). */
export function offerRates(offer: OfferSnapshot) {
  const miles = offer.pickupMiles === null || offer.tripMiles === null ? 0 : offer.pickupMiles + offer.tripMiles;
  const minutes = offer.pickupMinutes === null || offer.tripMinutes === null ? 0 : offer.pickupMinutes + offer.tripMinutes;
  return {
    totalMiles: miles > 0 ? miles : null,
    totalMinutes: minutes > 0 ? minutes : null,
    pencePerMile: miles > 0 ? Math.round(offer.farePence / miles) : null,
    pencePerHour: minutes > 0 ? Math.round(offer.farePence / minutes * 60) : null,
  };
}

export function formatPounds(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

/** "10 min · 5.1 mi", leaving out whatever OCR missed; "–" when both are missing. */
export function formatLeg(minutes: number | null, miles: number | null) {
  const parts = [minutes === null ? null : `${minutes} min`, miles === null ? null : `${miles.toFixed(1)} mi`].filter(Boolean);
  return parts.length ? parts.join(" · ") : "–";
}

export type Leg = { minutes: number | null; miles: number | null };

/** The phone's reading wins; a missing part is filled from our own route estimate, marked with ≈. */
export function legText(read: Leg, estimate: Leg | null) {
  if (read.minutes !== null && read.miles !== null) return formatLeg(read.minutes, read.miles);
  if (!estimate) return formatLeg(read.minutes, read.miles);
  const minutes = read.minutes ?? (estimate.minutes === null ? null : Math.max(1, Math.round(estimate.minutes)));
  const miles = read.miles ?? (estimate.miles === null ? null : Math.round(estimate.miles * 10) / 10);
  const text = formatLeg(minutes, miles);
  return text === "–" ? text : `≈ ${text}`;
}

/** No leg averages more than this; a reading that does has lost its decimal point. */
const MAX_AVERAGE_MPH = 75;

/**
 * The phone sometimes misses the decimal point, so "1.7 mi" arrives as 17. Only a whole number can be such
 * a misread. It is put right when the leg's own minutes make it impossibly fast, or when our own route is
 * under a third of it and a tenth of it fits that route better. Anything else is left exactly as read.
 */
export function repairMiles(read: Leg, estimate: Leg | null): Leg & { repaired: boolean } {
  const unchanged = { ...read, repaired: false };
  const { miles, minutes } = read;
  if (miles === null || miles < 1 || !Number.isInteger(miles)) return unchanged;
  const tooFast = minutes !== null && minutes > 0 && miles / minutes * 60 > MAX_AVERAGE_MPH;
  const route = estimate?.miles ?? null;
  const tooFar = route !== null && route > 0 && miles > route * 3 && Math.abs(Math.log(miles / 10 / route)) < Math.abs(Math.log(miles / route));
  return tooFast || tooFar ? { minutes, miles: miles / 10, repaired: true } : unchanged;
}

type ResolvedLeg = { minutes: number | null; miles: number | null; estimated: boolean };

/** One leg as shown: the phone's reading, with gaps filled from the route estimate. */
export function resolveLeg(read: Leg, estimate: Leg | null): ResolvedLeg {
  const minutes = read.minutes ?? (estimate?.minutes == null ? null : Math.max(1, Math.round(estimate.minutes)));
  const miles = read.miles ?? (estimate?.miles == null ? null : Math.round(estimate.miles * 10) / 10);
  const estimated = (read.minutes === null && minutes !== null) || (read.miles === null && miles !== null);
  return { minutes, miles, estimated };
}

/** Pickup plus destination leg; a part is only totalled when both legs have it. */
export function totalLegText(pickup: ResolvedLeg, destination: ResolvedLeg) {
  const minutes = pickup.minutes !== null && destination.minutes !== null ? pickup.minutes + destination.minutes : null;
  const miles = pickup.miles !== null && destination.miles !== null ? Math.round((pickup.miles + destination.miles) * 10) / 10 : null;
  const text = formatLeg(minutes, miles);
  return text !== "–" && (pickup.estimated || destination.estimated) ? `≈ ${text}` : text;
}

/**
 * Fare per mile over the whole trip as shown (pickup plus destination), in whole pence, and whether it
 * reaches the driver's threshold. Null until both legs have miles.
 */
export function tripRate(farePence: number, pickup: ResolvedLeg, destination: ResolvedLeg, thresholdPence: number) {
  if (pickup.miles === null || destination.miles === null) return null;
  const miles = pickup.miles + destination.miles;
  if (miles <= 0) return null;
  const pencePerMile = Math.round(farePence / miles);
  return { pencePerMile, good: pencePerMile >= thresholdPence, estimated: pickup.estimated || destination.estimated };
}

/** Our own router's fastest and lane-avoiding versions of one leg. */
export type LaneComparison = {
  fastMinutes: number;
  fastMiles: number;
  avoidMinutes: number;
  avoidMiles: number;
  /** The lane-avoiding route is (near enough) the fastest one. */
  same: boolean;
};

/**
 * The leg as it would be avoiding narrow lanes. Uber's own time and miles are scaled by how much longer
 * our router finds the lane-free route than its fastest route, so both legs stay comparable with the card.
 * With nothing read from the card, our router's own figures are used.
 */
export function avoidLanesLeg(shown: ResolvedLeg, comparison: LaneComparison): ResolvedLeg {
  if (comparison.same) return shown;
  const timeRatio = comparison.fastMinutes > 0 ? comparison.avoidMinutes / comparison.fastMinutes : 1;
  const mileRatio = comparison.fastMiles > 0 ? comparison.avoidMiles / comparison.fastMiles : 1;
  const minutes = shown.minutes !== null ? Math.max(1, Math.round(shown.minutes * timeRatio)) : Math.max(1, Math.round(comparison.avoidMinutes));
  const miles = Math.round((shown.miles !== null ? shown.miles * mileRatio : comparison.avoidMiles) * 10) / 10;
  return { minutes, miles, estimated: true };
}

/** Whether two router results are the same road route for display purposes. */
export function sameRoute(fastMiles: number, avoidMiles: number, fastMinutes: number, avoidMinutes: number) {
  return Math.abs(avoidMiles - fastMiles) < 0.05 && Math.abs(avoidMinutes - fastMinutes) < 1;
}

/** "≈ 12 min · 5.4 mi" for a lane-avoiding leg; "same" when it matches the fastest route. */
export function laneLegText(shown: ResolvedLeg, comparison: LaneComparison | null) {
  if (!comparison) return "–";
  if (comparison.same) return "same";
  const leg = avoidLanesLeg(shown, comparison);
  const text = formatLeg(leg.minutes, leg.miles);
  return text === "–" ? text : `≈ ${text}`;
}
