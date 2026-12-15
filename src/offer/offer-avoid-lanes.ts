import { fetchRouteCorridor } from "../ported-map/lib/route-graph";
import { evaluateRouteProfiles, type RoutePoint } from "../ported-map/lib/route-engine-core";
import { sameRoute, type LaneComparison } from "./offer-metrics.js";

export type LaneRoute = LaneComparison & { coordinates: [number, number][] };

/**
 * Beta: routes one leg with our own road router (OpenStreetMap roads via Overpass) twice, fastest and
 * avoiding narrow lanes, so the ride view can show what avoiding lanes costs. Null when it can't.
 */
export async function compareAvoidLanes(from: RoutePoint, to: RoutePoint, signal: AbortSignal): Promise<LaneRoute | null> {
  const corridor = await fetchRouteCorridor(from, to, signal);
  signal.throwIfAborted?.();
  // Let the page paint before the (synchronous) route search.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const nodes = new Map(corridor.nodes.map((node) => [node.id, node]));
  const evaluated = evaluateRouteProfiles(corridor.ways, nodes, from, to);
  const fast = evaluated.fast;
  const avoid = evaluated["avoid-lanes"];
  if (!fast || !avoid) return null;
  return {
    fastMinutes: fast.durationMinutes,
    fastMiles: fast.distanceMiles,
    avoidMinutes: avoid.durationMinutes,
    avoidMiles: avoid.distanceMiles,
    same: sameRoute(fast.distanceMiles, avoid.distanceMiles, fast.durationMinutes, avoid.durationMinutes),
    coordinates: avoid.coordinates,
  };
}
