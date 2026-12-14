import type { OfferSnapshot } from "./types.js";

/**
 * Placeholder offers until UberIntel sends real ones. The first is a real
 * offer captured on 13 Dec 2026; the others are made up in the same shape.
 * Field names follow UberIntel's dummy offer generator.
 */
export const DUMMY_OFFERS: OfferSnapshot[] = [
  {
    id: "dummy-kidderminster",
    capturedAt: "2026-12-13T16:06:00Z",
    farePence: 1207,
    rideType: "UberX Exclusive",
    cardType: "BLUE",
    pickupMinutes: 10,
    pickupMiles: 5.1,
    tripMinutes: 20,
    tripMiles: 9.5,
    pickup: { name: "The Kingfisher", area: "Kidderminster", postcode: "DY6 0EN" },
    destination: { name: "Kidderminster Town Hall", area: "Kidderminster", postcode: "DY10 1DB" },
    isReservation: true,
    isMultiStop: true,
    stopCount: 1,
  },
  {
    id: "dummy-wolverhampton",
    capturedAt: "2026-12-13T15:54:00Z",
    farePence: 1051,
    holidayPayPence: 68,
    rideType: "UberX",
    cardType: "BLACK",
    pickupMinutes: 12,
    pickupMiles: 4.4,
    tripMinutes: 16,
    tripMiles: 5.3,
    riderRating: "4.81",
    pickup: { name: "Bentley Bridge Retail Park", area: "Wednesfield", postcode: "WV11 1BP", lat: 52.6008, lon: -2.0763 },
    destination: { name: "Walsall Bus Station", area: "Walsall", postcode: "WS1 1SL", lat: 52.585, lon: -1.983 },
  },
  {
    id: "dummy-airport",
    capturedAt: "2026-12-13T16:30:00Z",
    farePence: 2740,
    rideType: "Priority",
    cardType: "BLUE",
    pickupMinutes: 6,
    pickupMiles: 2.3,
    tripMinutes: 26,
    tripMiles: 10.8,
    holidayPayPence: 68,
    pickup: { name: "New Street Station", area: "Birmingham", postcode: "B2 4QA" },
    destination: { name: "Birmingham Airport", area: "Solihull", postcode: "B26 3QJ" },
  },
];
