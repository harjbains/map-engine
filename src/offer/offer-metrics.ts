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
