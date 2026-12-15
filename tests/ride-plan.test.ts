import test from "node:test";
import assert from "node:assert/strict";
import { acceptRide, droppedOff, EMPTY_RIDE_PLAN, isPlanStop, pickedUp, rideOnPosition, rideStops, startRideNow } from "../src/offer/ride-plan.js";

const stop = (id: string, latitude: number, longitude: number) => ({ id, name: id, context: "", latitude, longitude });
const ride1 = rideStops("r1", stop("r1-pickup", 52.5, -2.18), stop("r1-destination", 52.39, -2.25));
const ride2 = rideStops("r2", stop("r2-pickup", 52.4, -2.2), stop("r2-destination", 52.45, -2.1));

test("an accepted ride starts when nothing is under way, and a second one queues", () => {
  const first = acceptRide(EMPTY_RIDE_PLAN, ride1);
  assert.equal(first.action?.type, "toA");
  const second = acceptRide(first.plan, ride2);
  assert.equal(second.action, null);
  assert.deepEqual(second.plan.queue.map((ride) => ride.offerId), ["r2"]);
  // The same accept arriving twice changes nothing.
  assert.equal(acceptRide(second.plan, ride2).plan, second.plan);
});

test("a ride the phone says came mid-trip queues even with no ride under way", () => {
  const result = acceptRide(EMPTY_RIDE_PLAN, ride1, true);
  assert.equal(result.action, null);
  assert.equal(result.plan.current, null);
  assert.equal(result.plan.queue.length, 1);
});

test("within 100 m of A it moves on to B; at B the queued ride starts", () => {
  let plan = acceptRide(acceptRide(EMPTY_RIDE_PLAN, ride1).plan, ride2).plan;
  assert.equal(rideOnPosition(plan, { latitude: 52.49, longitude: -2.18 }).action, null, "1.1 km away: nothing yet");
  const atA = rideOnPosition(plan, { latitude: 52.5005, longitude: -2.18 });
  assert.equal(atA.action?.type, "toB");
  plan = atA.plan;
  const atB = rideOnPosition(plan, { latitude: 52.3905, longitude: -2.25 });
  assert.equal(atB.action?.type, "toA");
  assert.equal(atB.plan.current?.offerId, "r2");
  assert.equal(atB.plan.queue.length, 0);
  const end = droppedOff(pickedUp(atB.plan).plan);
  assert.equal(end.action?.type, "finished");
  assert.equal(end.plan.current, null);
});

test("Navigate to A by hand starts that ride now and takes it out of the queue", () => {
  const queued = acceptRide(acceptRide(EMPTY_RIDE_PLAN, ride1).plan, ride2).plan;
  const now = startRideNow(queued, ride2);
  assert.equal(now.plan.current?.offerId, "r2");
  assert.equal(now.plan.queue.length, 0);
  assert.ok(isPlanStop(now.plan, "r2-destination-ride-destination"));
  assert.ok(!isPlanStop(now.plan, "somewhere-else"));
});
