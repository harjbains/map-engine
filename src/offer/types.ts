/**
 * Shape of one ride offer as UberIntel reads it off the Uber driver app.
 * Field-for-field this mirrors what the Android OCR pipeline extracts, so real
 * offers can replace the dummy data without changing the modal.
 */
/** BLUE = "Exclusive" cards with a "Confirm" button; BLACK = "Trip Radar" cards with "I'm Interested". */
export type OfferCardType = "BLUE" | "BLACK";

export type OfferLocation = {
  /** Place or street from the card's address line, e.g. "Kidderminster Town Hall". */
  name: string;
  /** Town or district, e.g. "Kidderminster". */
  area?: string;
  /** UK postcode as printed: usually full ("DY10 1DB"), sometimes district only ("DY3"). */
  postcode: string;
  /** Optional known position; when absent the postcode is looked up. */
  lat?: number;
  lon?: number;
};

export type OfferSnapshot = {
  id: string;
  /** ISO time the offer was first seen. */
  capturedAt: string;
  farePence: number;
  /** The "est. holiday entitlement" line on the card, if shown. */
  holidayPayPence?: number;
  /** e.g. "UberX", "UberXL", "UberX Exclusive", "Priority". */
  rideType: string;
  cardType: OfferCardType;
  riderRating?: string;
  pickupMinutes: number;
  pickupMiles: number;
  tripMinutes: number;
  tripMiles: number;
  pickup: OfferLocation;
  destination: OfferLocation;
};
