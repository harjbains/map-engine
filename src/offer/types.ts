/**
 * Shape of one ride offer as UberIntel reads it off the Uber driver app.
 * Field-for-field this mirrors what the Android OCR pipeline extracts, so real
 * offers can replace the dummy data without changing the modal.
 */
/** BLUE = "Exclusive" cards with a "Confirm" button; BLACK = "Trip Radar" cards with "I'm Interested". */
export type OfferCardType = "BLUE" | "BLACK";

export type OfferLocation = {
  /** Place or street from the card's address line, e.g. "Kidderminster Town Hall". */
  name: string | null;
  /** Town or district, e.g. "Kidderminster". */
  area?: string | null;
  /** UK postcode as printed: usually full ("DY10 1DB"), sometimes district only ("DY3"). */
  postcode: string | null;
  /** Optional known position; when absent the postcode is looked up. */
  lat?: number | null;
  lon?: number | null;
};

export type OfferSnapshot = {
  id: string;
  /** ISO time the offer was first seen. */
  capturedAt: string;
  farePence: number;
  /** The "est. holiday entitlement" line on the card, if shown. */
  holidayPayPence?: number | null;
  /** e.g. "UberX", "UberXL", "UberX Exclusive", "Priority". */
  rideType: string | null;
  cardType: OfferCardType | null;
  riderRating?: string | null;
  /** OCR can miss any of these on a real card, so they may be null. */
  pickupMinutes: number | null;
  pickupMiles: number | null;
  tripMinutes: number | null;
  tripMiles: number | null;
  /** Rides Harj tends to avoid; highlighted on the map. */
  isReservation?: boolean;
  isMultiStop?: boolean;
  /** Extra stops, when the card says how many. */
  stopCount?: number | null;
  /** When the phone saw this ride accepted (Beta starts navigation from it). */
  acceptedAt?: string | null;
  /** The phone saw this offer while already on a trip (Beta queues it after the current drop-off). */
  duringTrip?: boolean;
  /** True for offers from UberIntel's dummy generator. */
  isDummy?: boolean;
  pickup: OfferLocation;
  destination: OfferLocation;
};
