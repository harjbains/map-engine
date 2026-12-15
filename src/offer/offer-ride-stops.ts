import { displayPostcode, placeOfferLocation, type ResolvedPoint } from "./offer-location.js";
import { rideStops, type RideStops } from "./ride-plan.js";
import type { OfferSnapshot } from "./types.js";

/** Navigation stops for an offer from already placed points (the ride view has them). */
export function stopsFromPoints(offer: OfferSnapshot, pickup: ResolvedPoint, destination: ResolvedPoint | null): RideStops {
  const pickupPostcode = displayPostcode(offer.pickup);
  const destinationPostcode = displayPostcode(offer.destination);
  return rideStops(
    offer.id,
    { id: `${offer.id}-pickup`, name: pickupPostcode ? `Pickup ${pickupPostcode}` : "Pickup", context: offer.pickup.area ?? "", latitude: pickup.latitude, longitude: pickup.longitude },
    destination ? { id: `${offer.id}-destination`, name: destinationPostcode ? `Drop-off ${destinationPostcode}` : "Drop-off", context: offer.destination.area ?? "", latitude: destination.latitude, longitude: destination.longitude } : null,
  );
}

/** Places A and B for an accepted offer; null when A can't be placed. */
export async function offerRideStops(offer: OfferSnapshot, signal?: AbortSignal): Promise<RideStops | null> {
  const [pickup, destination] = await Promise.all([placeOfferLocation(offer.pickup, signal), placeOfferLocation(offer.destination, signal)]);
  return pickup ? stopsFromPoints(offer, pickup, destination) : null;
}
