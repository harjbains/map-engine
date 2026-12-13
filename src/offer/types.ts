/**
 * Shape of one ride offer as UberIntel reads it off the Uber driver app.
 * Field-for-field this mirrors what the Android OCR pipeline extracts, so real
 * offers can replace the dummy data without changing the modal.
 */
export type OfferCardStyle = "blue" | "black";

export type OfferLocation = {
  /** The address line(s) shown on the card, without the postcode. */
  address: string;
  /** Full UK postcode as printed on the card, e.g. "DY10 1DB". */
  postcode: string;
};

export type OfferSnapshot = {
  id: string;
  /** ISO time the offer was first seen. */
  capturedAt: string;
  farePence: number;
  /** e.g. "UberX", "UberX Exclusive", "Priority", "Comfort". */
  rideType: string;
  /** Blue cards use a "Confirm" button, black cards "I'm Interested". */
  cardStyle: OfferCardStyle;
  pickupMinutes: number;
  pickupMiles: number;
  tripMinutes: number;
  tripMiles: number;
  pickup: OfferLocation;
  destination: OfferLocation;
};
