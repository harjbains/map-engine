import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { londonToday } from "../uber/calendar.js";
import { penceFromGbp } from "../uber/money.js";
import type { UberOfferRow } from "./live-offers.js";
import type { OfferSnapshot } from "./types.js";

/** What the running total needs from one of today's offers. */
export type DayRide = { id: string; capturedAt: number; acceptedAt: number | null; farePence: number; minutes: number };
/** Today's figure saved by hand in Update Earnings, and when it was last saved. */
export type SavedEarnings = { pence: number; at: number | null };
export type DayLog = { day?: string; rides: DayRide[]; saved: SavedEarnings };

/** Longer than this with no offer and no ride under way counts as a break, not working time. */
export const BREAK_MINUTES = 45;
const MINUTE = 60_000;

export function rideFromRow(row: UberOfferRow): DayRide {
  return {
    id: row.id,
    capturedAt: Date.parse(row.captured_at),
    acceptedAt: row.accepted_at ? Date.parse(row.accepted_at) : null,
    farePence: row.fare_pence,
    minutes: (row.pickup_minutes ?? 0) + (row.trip_minutes ?? 0),
  };
}

/** Minutes worked up to `until`: offers seen and rides driven, joined up across anything shorter than a break. */
export function workedMinutes(rides: DayRide[], until: number) {
  const spans = rides
    .flatMap((ride) => [[ride.capturedAt, ride.capturedAt], ...(ride.acceptedAt === null ? [] : [[ride.acceptedAt, ride.acceptedAt + ride.minutes * MINUTE]])] as [number, number][])
    .concat([[until, until]])
    .filter(([start]) => start <= until)
    .map(([start, end]) => [start, Math.min(end, until)] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let from = spans[0]![0];
  let to = spans[0]![1];
  for (const [start, end] of spans) {
    if (start - to > BREAK_MINUTES * MINUTE) {
      total += to - from;
      from = start;
      to = end;
    } else to = Math.max(to, end);
  }
  return (total + to - from) / MINUTE;
}

/**
 * Today's earnings and £ per hour if this offer is accepted, worked out at the moment it arrived.
 * Earnings so far are the hand-saved figure plus rides accepted since it was saved, or all of today's
 * accepted fares if that is more. The hour rate runs to the end of this ride, pickup included, and
 * after the ride under way when the offer came during a trip.
 */
export function ifAccepted(log: DayLog, offer: Pick<OfferSnapshot, "id" | "farePence" | "duringTrip" | "acceptedAt">, rideMinutes: number | null, at: number) {
  const others = log.rides.filter((ride) => ride.id !== offer.id && ride.capturedAt <= at);
  const accepted = others.filter((ride) => ride.acceptedAt !== null);
  const sum = (rides: DayRide[]) => rides.reduce((total, ride) => total + ride.farePence, 0);
  const savedAt = log.saved.at;
  // Reopening an accepted ride after saving earnings: the saved figure already includes it.
  const offerAccepted = offer.acceptedAt ? Date.parse(offer.acceptedAt) : null;
  const alreadySaved = offerAccepted !== null && savedAt !== null && log.saved.pence > 0 && savedAt > offerAccepted;
  const sinceSaved = accepted.filter((ride) => savedAt === null || ride.acceptedAt! > savedAt);
  const totalPence = alreadySaved
    ? Math.max(log.saved.pence, sum(accepted) + offer.farePence)
    : Math.max(log.saved.pence + sum(sinceSaved), sum(accepted)) + offer.farePence;

  let pencePerHour: number | null = null;
  if (rideMinutes !== null && rideMinutes > 0) {
    const finish = offer.duringTrip ? Math.max(at, ...accepted.map((ride) => ride.acceptedAt! + ride.minutes * MINUTE)) : at;
    const minutes = workedMinutes(others, finish) + rideMinutes;
    pencePerHour = Math.round(totalPence / minutes * 60);
  }
  return { totalPence, pencePerHour };
}

const EMPTY: DayLog = { rides: [], saved: { pence: 0, at: null } };

/** Today's offers and saved earnings, kept current as offers arrive and earnings are saved. Null until loaded. */
export function useDayLog(client: SupabaseClient<any>, signedIn: boolean, refreshKey: unknown) {
  const [log, setLog] = useState<DayLog | null>(null);

  const load = useCallback(async () => {
    const today = londonToday();
    const [offers, record] = await Promise.all([
      client.from("uber_offers").select("*").gte("captured_at", new Date(Date.now() - 26 * 60 * MINUTE).toISOString()).order("captured_at", { ascending: false }).limit(1000),
      client.from("uber_day_records").select("gross_earnings,updated_at").eq("date", today).maybeSingle(),
    ]);
    if (offers.error || record.error) return null;
    const rides = ((offers.data ?? []) as UberOfferRow[])
      .filter((row) => !row.is_dummy && londonToday(new Date(row.captured_at)) === today)
      .map(rideFromRow);
    const saved = record.data ? { pence: penceFromGbp(record.data.gross_earnings), at: Date.parse(record.data.updated_at) } : EMPTY.saved;
    return { day: today, rides, saved };
  }, [client]);

  useEffect(() => {
    if (!signedIn) { setLog(null); return; }
    let cancelled = false;
    let request = 0;
    const refresh = () => {
      const mine = ++request;
      void load().then((next) => { if (!cancelled && next && mine === request) setLog(next); }, () => undefined);
    };
    refresh();
    const channel = client
      .channel("uber-day-log")
      .on("postgres_changes", { event: "*", schema: "public", table: "uber_offers" }, refresh)
      .subscribe((status) => { if (status === "SUBSCRIBED") refresh(); });
    return () => { cancelled = true; void client.removeChannel(channel); };
  }, [client, signedIn, load, refreshKey]);

  // A page left open overnight must not show yesterday's total on the first ride of the day.
  return log && log.day === londonToday() ? log : null;
}
