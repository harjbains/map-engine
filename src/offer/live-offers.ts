import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OfferCardType, OfferSnapshot } from "./types.js";

/** One row of public.uber_offers, as Realtime delivers it. */
export type UberOfferRow = {
  id: string;
  client_offer_id: string;
  captured_at: string;
  received_at: string;
  card_type: string | null;
  ride_type: string | null;
  fare_pence: number;
  holiday_pay_pence: number | null;
  rider_rating: string | null;
  pickup_minutes: number | null;
  pickup_miles: number | string | null;
  trip_minutes: number | null;
  trip_miles: number | string | null;
  pickup_name: string | null;
  pickup_area: string | null;
  pickup_postcode: string | null;
  pickup_lat: number | null;
  pickup_lon: number | null;
  destination_name: string | null;
  destination_area: string | null;
  destination_postcode: string | null;
  destination_lat: number | null;
  destination_lon: number | null;
  is_dummy: boolean;
  is_reservation?: boolean;
  is_multi_stop?: boolean;
  stop_count?: number | null;
};

/** Offers older than this when they arrive (e.g. replayed after a signal gap) don't pop up. */
export const LIVE_OFFER_MAX_AGE_MS = 2 * 60_000;

function toNumber(value: number | string | null): number | null {
  if (value === null) return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function cardType(value: string | null): OfferCardType | null {
  return value === "BLUE" || value === "BLACK" ? value : null;
}

export function offerFromRow(row: UberOfferRow): OfferSnapshot {
  return {
    id: row.id,
    capturedAt: row.captured_at,
    farePence: row.fare_pence,
    holidayPayPence: row.holiday_pay_pence,
    rideType: row.ride_type,
    cardType: cardType(row.card_type),
    riderRating: row.rider_rating,
    pickupMinutes: row.pickup_minutes,
    pickupMiles: toNumber(row.pickup_miles),
    tripMinutes: row.trip_minutes,
    tripMiles: toNumber(row.trip_miles),
    isDummy: row.is_dummy,
    isReservation: row.is_reservation ?? false,
    isMultiStop: (row.is_multi_stop ?? false) || (row.stop_count ?? 0) > 0,
    stopCount: row.stop_count ?? null,
    pickup: { name: row.pickup_name, area: row.pickup_area, postcode: row.pickup_postcode, lat: row.pickup_lat, lon: row.pickup_lon },
    destination: { name: row.destination_name, area: row.destination_area, postcode: row.destination_postcode, lat: row.destination_lat, lon: row.destination_lon },
  };
}

export function isFreshOffer(row: Pick<UberOfferRow, "captured_at" | "received_at">, now: number) {
  const seen = Date.parse(row.captured_at) || Date.parse(row.received_at);
  return Number.isFinite(seen) && now - seen <= LIVE_OFFER_MAX_AGE_MS;
}

/** Refreshes the open offer when its row is filled in; never opens a dismissed or different offer. */
export function applyOfferUpdate(current: OfferSnapshot | null, row: UberOfferRow): OfferSnapshot | null {
  return current && current.id === row.id ? offerFromRow(row) : current;
}

/**
 * Listens for offers the UberIntel phone sends while the owner is signed in,
 * and returns the newest one. Row-level security means only the signed-in
 * owner's offers arrive.
 */
export function useLiveOffers(client: SupabaseClient<any>, signedIn: boolean) {
  const [offer, setOffer] = useState<OfferSnapshot | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    const channel = client
      .channel("uber-offers-live")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "uber_offers" }, (payload) => {
        const row = payload.new as UberOfferRow;
        if (!isFreshOffer(row, Date.now())) return;
        setOffer(offerFromRow(row));
      })
      // The phone re-sends an offer as later frames read more of the card; refresh it if it is open.
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "uber_offers" }, (payload) => {
        const row = payload.new as UberOfferRow;
        setOffer((current) => applyOfferUpdate(current, row));
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [client, signedIn]);

  return { offer, dismiss: () => setOffer(null) };
}
