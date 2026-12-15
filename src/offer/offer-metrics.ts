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

type ResolvedLeg = Leg & { estimated: boolean };

/** The phone's reading wins; a missing part is filled from our own route estimate. */
function resolveLeg(read: Leg, estimate: Leg | null): ResolvedLeg {
  if ((read.minutes !== null && read.miles !== null) || !estimate) return { ...read, estimated: false };
  const minutes = read.minutes ?? (estimate.minutes === null ? null : Math.max(1, Math.round(estimate.minutes)));
  const miles = read.miles ?? (estimate.miles === null ? null : Math.round(estimate.miles * 10) / 10);
  return { minutes, miles, estimated: minutes !== read.minutes || miles !== read.miles };
}

function resolvedText(leg: ResolvedLeg) {
  const text = formatLeg(leg.minutes, leg.miles);
  return leg.estimated && text !== "–" ? `≈ ${text}` : text;
}

/** The phone's reading wins; a missing part is filled from our own route estimate, marked with ≈. */
export function legText(read: Leg, estimate: Leg | null) {
  return resolvedText(resolveLeg(read, estimate));
}

/** Pickup leg + destination leg, added up; a part missing from either leg is left out. Marked ≈ when any part was estimated. */
export function totalLegText(pickup: { read: Leg; estimate: Leg | null }, destination: { read: Leg; estimate: Leg | null }) {
  const a = resolveLeg(pickup.read, pickup.estimate);
  const b = resolveLeg(destination.read, destination.estimate);
  return resolvedText({
    minutes: a.minutes === null || b.minutes === null ? null : a.minutes + b.minutes,
    miles: a.miles === null || b.miles === null ? null : Math.round((a.miles + b.miles) * 10) / 10,
    estimated: a.estimated || b.estimated,
  });
}
