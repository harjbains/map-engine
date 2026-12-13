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
