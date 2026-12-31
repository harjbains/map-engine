// @ts-nocheck
import assert from "node:assert/strict";
import test from "node:test";
import { correctOcrPostcode, normalisePostcode, postcodeFromText, resolveOfferPostcode, straightLineMiles } from "../src/offer/offer-location.js";
import { formatPounds, offerRates } from "../src/offer/offer-metrics.js";
import { DUMMY_OFFERS } from "../src/offer/dummy-offers.js";

const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("normalisePostcode puts the space before the inward code", () => {
  assert.equal(normalisePostcode("dy101db"), "DY10 1DB");
  assert.equal(normalisePostcode(" WV3  7JE "), "WV3 7JE");
});

test("resolveOfferPostcode uses a live postcode", async () => {
  const calls: string[] = [];
  const point = await resolveOfferPostcode("DY6 0EN", undefined, async (url) => { calls.push(url); return reply(200, { result: { latitude: 52.501042, longitude: -2.182971 } }); });
  assert.deepEqual(point, { latitude: 52.501042, longitude: -2.182971, precision: "postcode" });
  assert.equal(calls.filter((url) => url.includes("/postcodes/")).length, 1);
});

test("resolveOfferPostcode falls back to a retired postcode's position", async () => {
  const point = await resolveOfferPostcode("DY10 1DB", undefined, async () => reply(404, { status: 404, terminated: { latitude: 52.386774, longitude: -2.249043 } }));
  assert.deepEqual(point, { latitude: 52.386774, longitude: -2.249043, precision: "retired-postcode" });
});

test("resolveOfferPostcode falls back to the district centre", async () => {
  const point = await resolveOfferPostcode("B1 9ZZ", undefined, async (url) => url.includes("/outcodes/B1")
    ? reply(200, { result: { latitude: 52.48, longitude: -1.91 } })
    : reply(404, { status: 404, error: "Postcode not found" }));
  assert.deepEqual(point, { latitude: 52.48, longitude: -1.91, precision: "district" });
});

test("resolveOfferPostcode returns null when nothing is found", async () => {
  assert.equal(await resolveOfferPostcode("ZZ9 9ZZ", undefined, async () => reply(404, {})), null);
});

test("straightLineMiles measures pickup to destination", () => {
  const miles = straightLineMiles({ latitude: 52.501042, longitude: -2.182971, precision: "postcode" }, { latitude: 52.386774, longitude: -2.249043, precision: "postcode" });
  assert.ok(miles > 8 && miles < 8.5, `got ${miles}`);
});

test("offerRates covers pickup leg and trip together", () => {
  const rates = offerRates(DUMMY_OFFERS[0]);
  assert.equal(rates.totalMinutes, 30);
  assert.equal(rates.totalMiles?.toFixed(1), "14.6");
  assert.equal(rates.pencePerMile, 83);
  assert.equal(rates.pencePerHour, 2414);
  assert.equal(formatPounds(1207), "£12.07");
});

test("resolveOfferPostcode places a district-only postcode such as DY3", async () => {
  const point = await resolveOfferPostcode("DY3", undefined, async (url) => url.endsWith("/outcodes/DY3")
    ? reply(200, { result: { latitude: 52.53, longitude: -2.12 } })
    : reply(404, {}));
  assert.deepEqual(point, { latitude: 52.53, longitude: -2.12, precision: "district" });
});

import { applyOfferUpdate, isFreshOffer, offerFromRow } from "../src/offer/live-offers.js";
import { formatLeg } from "../src/offer/offer-metrics.js";

const row = {
  id: "row-1", client_offer_id: "c1", captured_at: "2026-12-13T19:00:00Z", received_at: "2026-12-13T19:00:01Z",
  card_type: "BLACK", ride_type: "UberX", fare_pence: 456, holiday_pay_pence: null, rider_rating: null,
  pickup_minutes: 4, pickup_miles: "1.2", trip_minutes: null, trip_miles: null,
  pickup_name: "Compton Road", pickup_area: null, pickup_postcode: "WV3 7JE", pickup_lat: null, pickup_lon: null,
  destination_name: null, destination_area: null, destination_postcode: "DY3", destination_lat: null, destination_lon: null,
  is_dummy: false,
};

test("offerFromRow maps a database row, keeping OCR gaps as null", () => {
  const offer = offerFromRow(row);
  assert.equal(offer.cardType, "BLACK");
  assert.equal(offer.pickupMiles, 1.2);
  assert.equal(offer.tripMiles, null);
  assert.equal(offer.destination.name, null);
  assert.equal(offer.destination.postcode, "DY3");
  assert.equal(offerFromRow({ ...row, card_type: "GREEN" }).cardType, null);
});

test("isFreshOffer ignores offers replayed long after capture", () => {
  const captured = Date.parse(row.captured_at);
  assert.equal(isFreshOffer(row, captured + 30_000), true);
  assert.equal(isFreshOffer(row, captured + 10 * 60_000), false);
});

test("formatLeg and offerRates cope with missing values", () => {
  assert.equal(formatLeg(10, 5.1), "10 min · 5.1 mi");
  assert.equal(formatLeg(null, 5.1), "5.1 mi");
  assert.equal(formatLeg(null, null), "–");
  const rates = offerRates(offerFromRow(row));
  assert.equal(rates.pencePerMile, null);
  assert.equal(rates.totalMiles, null);
});

test("applyOfferUpdate refreshes only the open offer", () => {
  const open = offerFromRow(row);
  const filled = { ...row, trip_minutes: 12, destination_name: "Town Hall" };
  assert.equal(applyOfferUpdate(open, filled)?.tripMinutes, 12);
  assert.equal(applyOfferUpdate(open, { ...filled, id: "other" }), open);
  assert.equal(applyOfferUpdate(null, filled), null);
});

test("correctOcrPostcode fixes misread district digits", () => {
  assert.equal(correctOcrPostcode("WVi0 8QR"), "WV10 8QR");
  assert.equal(correctOcrPostcode("DYIO 1DB"), "DY10 1DB");
  assert.equal(correctOcrPostcode("WS1 lSL"), "WS1 1SL");
  assert.equal(correctOcrPostcode("WV3 7JE"), null);
  assert.equal(correctOcrPostcode("WV10 8QR"), null);
  assert.equal(correctOcrPostcode("M1 1AA"), null);
});

test("resolveOfferPostcode retries once with the OCR-corrected postcode", async () => {
  const urls: string[] = [];
  const point = await resolveOfferPostcode("WVi0 8QR", undefined, async (url) => {
    urls.push(url);
    return url.endsWith("/postcodes/WV10%208QR") ? reply(200, { result: { latitude: 52.61, longitude: -2.1 } }) : reply(404, {});
  });
  assert.deepEqual(point, { latitude: 52.61, longitude: -2.1, precision: "postcode" });
  assert.ok(urls.some((url) => url.endsWith("/postcodes/WV10%208QR")));
});

test("normalisePostcode keeps a 4-character district whole", () => {
  assert.equal(normalisePostcode("WV14"), "WV14");
  assert.equal(normalisePostcode("wv6 0pq"), "WV6 0PQ");
  assert.equal(normalisePostcode("B2 4QA"), "B2 4QA");
});

test("correctOcrPostcode fixes the 20:50 live offer's misreads by position", () => {
  assert.equal(correctOcrPostcode("wV6 OPQ"), "WV6 0PQ");
  assert.equal(correctOcrPostcode("WV14"), null);
  assert.equal(correctOcrPostcode("B26 3QJ"), null);
  assert.equal(correctOcrPostcode("WS1 1S1"), "WS1 1SI");
});

test("postcodeFromText reads a postcode off the end of an address line", () => {
  assert.equal(postcodeFromText("58 Carter Road, Wolverhampton, wV6 OPQ"), "WV6 0PQ");
  assert.equal(postcodeFromText("30 Foster Avenue, Bilston WV14"), "WV14");
  assert.equal(postcodeFromText("Kidderminster Town Hall"), null);
  assert.equal(postcodeFromText(null), null);
});

test("resolveOfferPostcode places a 4-character district like WV14", async () => {
  const urls: string[] = [];
  const point = await resolveOfferPostcode("WV14", undefined, async (url) => {
    urls.push(url);
    return url.endsWith("/outcodes/WV14") ? reply(200, { result: { latitude: 52.557, longitude: -2.079 } }) : reply(404, {});
  });
  assert.deepEqual(point, { latitude: 52.557, longitude: -2.079, precision: "district" });
});

test("resolveOfferPostcode tries the corrected full postcode before the district", async () => {
  const point = await resolveOfferPostcode("wV6 OPQ", undefined, async (url) =>
    url.endsWith("/postcodes/WV6%200PQ") ? reply(200, { result: { latitude: 52.6, longitude: -2.2 } })
    : url.includes("/outcodes/") ? reply(200, { result: { latitude: 1, longitude: 1 } })
    : reply(404, {}));
  assert.deepEqual(point, { latitude: 52.6, longitude: -2.2, precision: "postcode" });
});

test("offerFromRow maps reservation and multi-stop flags", () => {
  const plain = offerFromRow(row);
  assert.equal(plain.isReservation, false);
  assert.equal(plain.isMultiStop, false);
  assert.equal(plain.stopCount, null);
  const flagged = offerFromRow({ ...row, is_reservation: true, is_multi_stop: false, stop_count: 2 });
  assert.equal(flagged.isReservation, true);
  assert.equal(flagged.isMultiStop, true, "a stop count implies a multi-stop ride");
  assert.equal(flagged.stopCount, 2);
});

import { legText } from "../src/offer/offer-metrics.js";

test("legText keeps the phone's reading and fills gaps from the route estimate", () => {
  assert.equal(legText({ minutes: 8, miles: 2.3 }, { minutes: 11, miles: 3.04 }), "8 min · 2.3 mi");
  assert.equal(legText({ minutes: null, miles: null }, { minutes: 11.4, miles: 3.04 }), "≈ 11 min · 3.0 mi");
  assert.equal(legText({ minutes: 5, miles: null }, { minutes: 9, miles: 4.26 }), "≈ 5 min · 4.3 mi");
  assert.equal(legText({ minutes: null, miles: null }, null), "–");
});

import { offerTileUrls } from "../src/offer/offer-warmup.js";

test("offerTileUrls covers zoom 10-12 around the car", () => {
  const urls = offerTileUrls("https://t.example/planet/{z}/{x}/{y}.pbf", -2.1288, 52.5862);
  assert.equal(urls.length, 27);
  assert.ok(urls.includes("https://t.example/planet/10/505/335.pbf"), "Wolverhampton's zoom-10 tile");
  assert.equal(new Set(urls).size, 27);
});

import { resolveLeg, totalLegText } from "../src/offer/offer-metrics.js";

test("totalLegText adds pickup and destination legs", () => {
  assert.equal(totalLegText(resolveLeg({ minutes: 8, miles: 2.3 }, null), resolveLeg({ minutes: 20, miles: 9.1 }, null)), "28 min · 11.4 mi");
  assert.equal(totalLegText(resolveLeg({ minutes: null, miles: null }, { minutes: 11, miles: 3 }), resolveLeg({ minutes: 20, miles: 9 }, null)), "≈ 31 min · 12.0 mi");
  assert.equal(totalLegText(resolveLeg({ minutes: null, miles: null }, null), resolveLeg({ minutes: 20, miles: 9 }, null)), "–");
});

import { avoidLanesLeg, laneLegText, sameRoute } from "../src/offer/offer-metrics.js";

test("avoid-lanes legs scale the card's figures by our router's lane-free penalty", () => {
  const comparison = { fastMinutes: 10, fastMiles: 5, avoidMinutes: 12, avoidMiles: 5.5, same: false };
  assert.deepEqual(avoidLanesLeg({ minutes: 20, miles: 9.5, estimated: false }, comparison), { minutes: 24, miles: 10.5, estimated: true });
  assert.equal(laneLegText({ minutes: 20, miles: 9.5, estimated: false }, comparison), "≈ 24 min · 10.5 mi");
  // Nothing read from the card: our router's own figures.
  assert.equal(laneLegText({ minutes: null, miles: null, estimated: false }, comparison), "≈ 12 min · 5.5 mi");
  assert.equal(laneLegText({ minutes: 20, miles: 9.5, estimated: false }, { ...comparison, same: true }), "same");
  assert.equal(laneLegText({ minutes: 20, miles: 9.5, estimated: false }, null), "–");
  assert.equal(sameRoute(5, 5.02, 10, 10), true);
  assert.equal(sameRoute(5, 5.4, 10, 11), false);
});

import { resolveLeg, tripRate } from "../src/offer/offer-metrics.js";

test("tripRate judges the whole trip, pickup included, against the threshold", () => {
  const pickup = resolveLeg({ minutes: 2, miles: 0.5 }, null);
  const destination = resolveLeg({ minutes: 4, miles: 1.2 }, null);
  assert.deepEqual(tripRate(435, pickup, destination, 90), { pencePerMile: 256, good: true, estimated: false });
  assert.equal(tripRate(153, pickup, destination, 90)?.good, true, "exactly the threshold is green");
  assert.equal(tripRate(150, pickup, destination, 90)?.good, false);
  assert.equal(tripRate(435, resolveLeg({ minutes: 2, miles: null }, null), destination, 90), null);
  assert.equal(tripRate(435, resolveLeg({ minutes: 2, miles: null }, { minutes: 2, miles: 0.5 }), destination, 90)?.estimated, true);
});

import { repairMiles } from "../src/offer/offer-metrics.js";

test("repairMiles puts back a lost decimal point and leaves real distances alone", () => {
  const miles = (minutes: number | null, read: number | null, route: number | null = null) => repairMiles({ minutes, miles: read }, route === null ? null : { minutes: null, miles: route }).miles;
  assert.equal(miles(6, 17), 1.7);
  assert.equal(miles(2, 5), 0.5, "0.5 read as 05");
  assert.equal(miles(25, 125), 12.5);
  assert.equal(miles(14, 17, 1.8), 1.7, "slow traffic: caught by our own route");
  assert.equal(miles(null, 17, 1.8), 1.7, "minutes missed: caught by our own route");
  assert.equal(miles(17, 17), 17, "a motorway run stays");
  assert.equal(miles(30, 17, 16.4), 17);
  assert.equal(miles(8, 3, 2.6), 3);
  assert.equal(miles(6, 1.7), 1.7);
  assert.equal(miles(6, null), null);
});

import { ifAccepted, workedMinutes, type DayRide } from "../src/offer/day-earnings.js";

test("ifAccepted gives today's total and hourly rate for an offer", () => {
  const at = (clock: string) => Date.parse(`2026-12-31T${clock}:00Z`);
  const ride = (id: string, clock: string, farePence: number, minutes: number, accepted = true): DayRide => ({ id, capturedAt: at(clock), acceptedAt: accepted ? at(clock) : null, farePence, minutes });
  const offer = { id: "new", farePence: 1000, acceptedAt: null, duringTrip: false };
  const none = { pence: 0, at: null };
  const rides = [ride("a", "04:00", 800, 20), ride("x", "04:25", 400, 15, false), ride("b", "04:30", 1200, 20)];

  // 04:00 to 05:00 worked, then a 20 minute ride: £30 over 80 minutes.
  assert.deepEqual(ifAccepted({ rides, saved: none }, offer, 20, at("05:00")), { totalPence: 3000, pencePerHour: 2250 });
  // A saved figure covers a ride the phone missed; only rides accepted since are added to it.
  assert.equal(ifAccepted({ rides, saved: { pence: 1500, at: at("04:28") } }, offer, 20, at("05:00")).totalPence, 3700);
  // A saved figure that is behind the rides doesn't lower the total.
  assert.equal(ifAccepted({ rides, saved: { pence: 500, at: at("04:59") } }, offer, 20, at("05:00")).totalPence, 3000);
  // Offered mid-trip at 04:40: the ride under way ends 04:50, so £30 over 70 minutes.
  assert.equal(ifAccepted({ rides, saved: none }, { ...offer, duringTrip: true }, 20, at("04:40")).pencePerHour, Math.round(3000 / 70 * 60));
  // The offer itself, once accepted, is never counted twice.
  const accepted = { ...offer, acceptedAt: "2026-12-31T05:00:30Z" };
  assert.equal(ifAccepted({ rides: [...rides, ride("new", "05:00", 1000, 20)], saved: none }, accepted, 20, at("05:00")).totalPence, 3000);
  assert.equal(ifAccepted({ rides, saved: { pence: 3000, at: at("05:30") } }, accepted, 20, at("05:00")).totalPence, 3000);
  assert.deepEqual(ifAccepted({ rides: [], saved: none }, offer, null, at("05:00")), { totalPence: 1000, pencePerHour: null });
});

test("workedMinutes leaves out a nap but keeps a quiet wait", () => {
  const at = (clock: string) => Date.parse(`2026-12-31T${clock}:00Z`);
  const seen = (clock: string, minutes = 0): DayRide => ({ id: clock, capturedAt: at(clock), acceptedAt: minutes ? at(clock) : null, farePence: 500, minutes });
  assert.equal(workedMinutes([seen("10:00", 20), seen("10:50")], at("11:00")), 60);
  assert.equal(workedMinutes([seen("10:00", 20), seen("13:00")], at("13:10")), 30);
});
