import { test } from "node:test";
import assert from "node:assert/strict";
import { markOffer, offerArrived, offerTimingGaps, setOfferTimingSender, type OfferTiming } from "../src/offer/offer-timing.ts";

test("records a live offer's steps once and sends them when the route is drawn", () => {
  (globalThis as any).localStorage = { store: {} as Record<string, string>, getItem(k: string) { return this.store[k] ?? null; }, setItem(k: string, v: string) { this.store[k] = v; } };
  const sent: OfferTiming[] = [];
  setOfferTimingSender((t) => { sent.push(t); });
  markOffer("demo", "shown", 5); // not live: ignored
  offerArrived("o1", "2026-12-15T19:00:00.000Z", "2026-12-15T19:00:00.400Z", Date.parse("2026-12-15T19:00:00.700Z"));
  const arrived = Date.parse("2026-12-15T19:00:00.700Z");
  markOffer("o1", "shown", arrived + 20);
  markOffer("o1", "pinsShown", arrived + 320);
  markOffer("o1", "pinsShown", arrived + 999);
  markOffer("o1", "routeShown", arrived + 1120);
  assert.equal(sent.length, 1);
  assert.deepEqual(offerTimingGaps(sent[0]), { phoneToDatabase: 400, databaseToScreen: 300, arrivedToShown: 20, shownToPins: 300, pinsToRoute: 800, arrivedToRoute: 1120 });
  markOffer("o1", "routeFailed", arrived + 2000);
  assert.equal(sent.length, 1);
  setOfferTimingSender(null);
});
