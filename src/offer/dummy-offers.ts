import type { OfferSnapshot } from "./types.js";

/**
 * Placeholder offers until UberIntel sends real ones. The first is a real
 * offer captured on 13 Dec 2026; the others are made up in the same shape.
 */
export const DUMMY_OFFERS: OfferSnapshot[] = [
  {
    id: "dummy-kidderminster",
    capturedAt: "2026-12-13T16:06:00Z",
    farePence: 1207,
    rideType: "UberX Exclusive",
    cardStyle: "blue",
    pickupMinutes: 10,
    pickupMiles: 5.1,
    tripMinutes: 20,
    tripMiles: 9.5,
    pickup: { address: "The Kingfisher, Kidderminster", postcode: "DY6 0EN" },
    destination: { address: "Kidderminster Town Hall", postcode: "DY10 1DB" },
  },
  {
    id: "dummy-wolverhampton",
    capturedAt: "2026-12-13T15:54:00Z",
    farePence: 456,
    rideType: "UberX",
    cardStyle: "black",
    pickupMinutes: 4,
    pickupMiles: 1.2,
    tripMinutes: 9,
    tripMiles: 2.6,
    pickup: { address: "Compton Road, Wolverhampton", postcode: "WV3 7JE" },
    destination: { address: "Wolverhampton Station", postcode: "WV1 1LE" },
  },
  {
    id: "dummy-airport",
    capturedAt: "2026-12-13T16:30:00Z",
    farePence: 2740,
    rideType: "Priority",
    cardStyle: "blue",
    pickupMinutes: 6,
    pickupMiles: 2.3,
    tripMinutes: 26,
    tripMiles: 10.8,
    pickup: { address: "New Street Station, Birmingham", postcode: "B2 4QA" },
    destination: { address: "Birmingham Airport", postcode: "B26 3QJ" },
  },
];
