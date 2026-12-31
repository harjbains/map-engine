import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { calculateRoute } from "../ported-map/lib/routing";
import { displayPostcode, placeOfferLocation, straightLineMiles, type ResolvedPoint } from "./offer-location.js";
import { avoidLanesLeg, formatLeg, formatPounds, laneLegText, repairMiles, resolveLeg, totalLegText, tripRate, type Leg } from "./offer-metrics.js";
import { compareAvoidLanes, type LaneRoute } from "./offer-avoid-lanes.js";
import { stopsFromPoints } from "./offer-ride-stops.js";
import type { RideStops } from "./ride-plan.js";
import type { OfferSnapshot } from "./types.js";
import { ifAccepted, type DayLog } from "./day-earnings.js";
import { setOfferPlaceNames } from "./offer-warmup.js";
import { markOffer } from "./offer-timing.js";
import "./offer-modal.css";
import "./offer-on-map.css";

const SOURCE = "live-offer-route";
const CASING = "live-offer-route-casing";
const LINE = "live-offer-route-line";
const PADDING = { top: 270, bottom: 150, left: 110, right: 110 };
/** With the clean screen the ride details sit at the very top, so the map can use more of the screen. */
const COMPACT_PADDING = { top: 195, bottom: 90, left: 70, right: 70 };

function pin(letter: string, tone: "pickup" | "destination", postcode: string | null) {
  const element = document.createElement("div");
  element.className = `offer-pin ${tone}`;
  element.textContent = letter;
  if (postcode) {
    const label = document.createElement("span");
    label.className = "offer-pin-postcode";
    label.textContent = postcode;
    element.append(label);
  }
  return element;
}

function firstPlaceLayer(map: maplibregl.Map) {
  return map.getStyle()?.layers?.find((layer) => layer.id.startsWith("place-"))?.id;
}

function drawRoute(map: maplibregl.Map, coordinates: [number, number][], dashed: boolean) {
  if (!map.getSource(SOURCE)) {
    map.addSource(SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const before = firstPlaceLayer(map);
    map.addLayer({ id: CASING, type: "line", source: SOURCE, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#03131d", "line-width": 11, "line-opacity": 0.8 } }, before);
    map.addLayer({ id: LINE, type: "line", source: SOURCE, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1fbfff", "line-width": 6 } }, before);
  }
  (map.getSource(SOURCE) as maplibregl.GeoJSONSource).setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });
  map.setPaintProperty(LINE, "line-dasharray", dashed ? [1.5, 1.5] : [1, 0]);
}

function removeRoute(map: maplibregl.Map) {
  for (const id of [LINE, CASING]) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}

const LANES_SOURCE = "live-offer-avoid-lanes";
const LANES_LINE = "live-offer-avoid-lanes-line";
export const AVOID_LANES_COLOUR = "#f5a524";

/** Beta: the lane-avoiding A→B route in amber, under the blue fastest route, so it shows where they differ. */
function drawLanesRoute(map: maplibregl.Map, coordinates: [number, number][] | null) {
  if (!coordinates) {
    if (map.getLayer(LANES_LINE)) map.removeLayer(LANES_LINE);
    if (map.getSource(LANES_SOURCE)) map.removeSource(LANES_SOURCE);
    return;
  }
  if (!map.getSource(LANES_SOURCE)) {
    map.addSource(LANES_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: LANES_LINE, type: "line", source: LANES_SOURCE, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": AVOID_LANES_COLOUR, "line-width": 9, "line-opacity": 0.95 } }, map.getLayer(CASING) ? CASING : firstPlaceLayer(map));
  }
  (map.getSource(LANES_SOURCE) as maplibregl.GeoJSONSource).setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });
}

type Status = { kind: "locating" } | { kind: "route"; miles: number } | { kind: "straight"; miles: number } | { kind: "unplaced" };
type CarPosition = { latitude: number; longitude: number };


export function badges(offer: OfferSnapshot) {
  const list: string[] = [];
  if (offer.isReservation) list.push("RESERVATION");
  if (offer.isMultiStop) list.push(offer.stopCount && offer.stopCount > 0 ? `${offer.stopCount} STOP${offer.stopCount === 1 ? "" : "S"}` : "MULTIPLE STOPS");
  return list;
}

/** A leg with gaps filled from our route; a repaired decimal point counts as an estimate, so it shows ≈. */
function shownLeg(read: ReturnType<typeof repairMiles>, estimate: Leg | null) {
  const leg = resolveLeg(read, estimate);
  return { ...leg, estimated: leg.estimated || read.repaired };
}

function shownText(leg: ReturnType<typeof shownLeg>) {
  const text = formatLeg(leg.minutes, leg.miles);
  return leg.estimated && text !== "–" ? `≈ ${text}` : text;
}

/** "6 min · 1.7 mi" on one line, or minutes above miles when the strip is narrow. */
function LegValue({ text }: { text: string }) {
  const [first, second] = text.split(" · ");
  return <b><span>{first}</span>{second && <><i className="leg-dot"> · </i><span>{second}</span></>}</b>;
}

/**
 * Draws a live offer on the main map: route from pickup (A) to destination (B),
 * zoomed out with area names, plus small boxes for distance to A, trip and fare.
 * Hides itself after `displaySeconds` (null: stays until hidden, used for the JOB button).
 */
export function OfferOnMap({ map, offer, displaySeconds, onHide, car = null, showPostcodes = true, compact = false, avoidLanes = false, goodRatePence = 90, dayLog = null, onNavigate }: { dayLog?: DayLog | null; goodRatePence?: number; map: maplibregl.Map; showPostcodes?: boolean; compact?: boolean; offer: OfferSnapshot; displaySeconds: number | null; onHide: () => void; car?: CarPosition | null; avoidLanes?: boolean; onNavigate?: (stops: RideStops) => void }) {
  const basePadding = compact ? COMPACT_PADDING : PADDING;
  const padding = { ...basePadding, top: basePadding.top + (avoidLanes ? 52 : 0) + (badges(offer).length ? 40 : 0) + (dayLog ? 40 : 0) };
  const [lanes, setLanes] = useState<{ state: "checking" | "done" | "failed"; pickup: LaneRoute | null; destination: LaneRoute | null }>({ state: "checking", pickup: null, destination: null });
  const [status, setStatus] = useState<Status>({ kind: "locating" });
  const [tripEstimate, setTripEstimate] = useState<Leg | null>(null);
  const [toAEstimate, setToAEstimate] = useState<Leg | null>(null);
  const carRef = useRef(car);
  carRef.current = car;
  const [points, setPoints] = useState<{ pickup: ResolvedPoint | null; destination: ResolvedPoint | null } | null>(null);
  const onHideRef = useRef(onHide);
  onHideRef.current = onHide;

  // Auto-hide, restarted when a different offer is shown.
  useEffect(() => {
    if (displaySeconds === null) return;
    const timer = window.setTimeout(() => onHideRef.current(), Math.max(1, displaySeconds) * 1000);
    return () => window.clearTimeout(timer);
  }, [offer.id, displaySeconds]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onHideRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    // Village and suburb names while the job is shown (a paint change, so it is instant).
    setOfferPlaceNames(map, true);
    return () => {
      setOfferPlaceNames(map, false);
      drawLanesRoute(map, null);
      removeRoute(map);
    };
  }, [map]);

  const pickupPostcode = displayPostcode(offer.pickup);
  const destinationPostcode = displayPostcode(offer.destination);

  useEffect(() => {
    const controller = new AbortController();
    const markers: maplibregl.Marker[] = [];
    setStatus({ kind: "locating" });
    setTripEstimate(null);
    setToAEstimate(null);
    setLanes({ state: "checking", pickup: null, destination: null });
    drawLanesRoute(map, null);

    // Beta: both legs again with our own router, fastest vs avoiding narrow lanes, one after the other
    // (to go easy on the free road-data service). Each leg shows as soon as it is ready.
    const checkLanes = async (pickup: ResolvedPoint | null, destination: ResolvedPoint | null, carNow: CarPosition | null) => {
      let tripLanes: LaneRoute | null = null;
      let pickupLanes: LaneRoute | null = null;
      let failed = false;
      try {
        if (pickup && destination) {
          tripLanes = await compareAvoidLanes(pickup, destination, controller.signal);
          if (controller.signal.aborted) return;
          if (tripLanes && !tripLanes.same) drawLanesRoute(map, tripLanes.coordinates);
          setLanes({ state: "checking", pickup: null, destination: tripLanes });
        }
      } catch { failed = true; }
      try {
        if (pickup && carNow) pickupLanes = await compareAvoidLanes(carNow, pickup, controller.signal);
      } catch { failed = true; }
      if (controller.signal.aborted) return;
      setLanes({ state: failed && !tripLanes && !pickupLanes ? "failed" : "done", pickup: pickupLanes, destination: tripLanes });
    };

    markOffer(offer.id, "shown");
    void (async () => {
      const [pickup, destination] = await Promise.all([
        placeOfferLocation(offer.pickup, controller.signal),
        placeOfferLocation(offer.destination, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      setPoints({ pickup, destination });
      const carNow = carRef.current;
      if (avoidLanes) void checkLanes(pickup, destination, carNow);
      if (pickup && carNow && (offer.pickupMinutes === null || offer.pickupMiles === null)) {
        // The phone missed the distance to A: estimate it from the car's GPS position.
        calculateRoute(carNow, { id: `${offer.id}-to-a`, name: "Pickup", context: pickupPostcode ?? "", ...pickup }, controller.signal)
          .then((leg) => { if (!controller.signal.aborted) setToAEstimate({ minutes: leg.durationMinutes, miles: leg.distanceMiles }); })
          .catch(() => { if (!controller.signal.aborted) setToAEstimate({ minutes: null, miles: straightLineMiles({ ...carNow, precision: "postcode" }, pickup) }); });
      }
      const bounds = new maplibregl.LngLatBounds();
      if (pickup) {
        markers.push(new maplibregl.Marker({ element: pin("A", "pickup", showPostcodes ? pickupPostcode : null) }).setLngLat([pickup.longitude, pickup.latitude]).addTo(map));
        bounds.extend([pickup.longitude, pickup.latitude]);
      }
      if (destination) {
        markers.push(new maplibregl.Marker({ element: pin("B", "destination", showPostcodes ? destinationPostcode : null) }).setLngLat([destination.longitude, destination.latitude]).addTo(map));
        bounds.extend([destination.longitude, destination.latitude]);
      }
      if (pickup || destination) markOffer(offer.id, "pinsShown");
      if (!pickup || !destination) {
        markOffer(offer.id, "routeFailed");
        removeRoute(map);
        setStatus({ kind: "unplaced" });
        if (!bounds.isEmpty()) map.easeTo({ center: bounds.getCenter(), zoom: 11, bearing: 0, pitch: 0, duration: 600 });
        return;
      }
      // Zoom to A and B with a dashed line straight away; the road route replaces it when it arrives.
      drawRoute(map, [[pickup.longitude, pickup.latitude], [destination.longitude, destination.latitude]], true);
      markOffer(offer.id, "lineShown");
      const first = { west: bounds.getWest(), east: bounds.getEast(), south: bounds.getSouth(), north: bounds.getNorth() };
      map.stop();
      map.fitBounds(bounds, { padding, maxZoom: 14, bearing: 0, pitch: 0, duration: 300 });
      try {
        const route = await calculateRoute(pickup, { id: offer.id, name: offer.destination.name ?? "Destination", context: destinationPostcode ?? "", ...destination }, controller.signal);
        if (controller.signal.aborted) return;
        drawRoute(map, route.geometry.coordinates, false);
        markOffer(offer.id, "routeShown");
        for (const coordinate of route.geometry.coordinates) bounds.extend(coordinate);
        setStatus({ kind: "route", miles: route.distanceMiles });
        setTripEstimate({ minutes: route.durationMinutes, miles: route.distanceMiles });
      } catch {
        if (controller.signal.aborted) return;
        drawRoute(map, [[pickup.longitude, pickup.latitude], [destination.longitude, destination.latitude]], true);
        markOffer(offer.id, "routeFailed");
        setStatus({ kind: "straight", miles: straightLineMiles(pickup, destination) });
        setTripEstimate({ minutes: null, miles: straightLineMiles(pickup, destination) });
      }
      // Refit only if the road route runs outside the first view.
      const slackLon = Math.max(0.01, (first.east - first.west) * 0.25);
      const slackLat = Math.max(0.006, (first.north - first.south) * 0.25);
      if (bounds.getWest() < first.west - slackLon || bounds.getEast() > first.east + slackLon
        || bounds.getSouth() < first.south - slackLat || bounds.getNorth() > first.north + slackLat) {
        map.fitBounds(bounds, { padding, maxZoom: 14, bearing: 0, pitch: 0, duration: 400 });
      }
    })();

    return () => {
      controller.abort();
      for (const marker of markers) marker.remove();
    };
    // Re-place only when a location changes, e.g. the destination arrives in a later frame.
  }, [map, offer.id, pickupPostcode, offer.pickup.lat, offer.pickup.lon, destinationPostcode, offer.destination.lat, offer.destination.lon, showPostcodes, avoidLanes]);

  const warnings = badges(offer);
  const pickupRead = repairMiles({ minutes: offer.pickupMinutes, miles: offer.pickupMiles }, toAEstimate);
  const destinationRead = repairMiles({ minutes: offer.tripMinutes, miles: offer.tripMiles }, tripEstimate);
  const roughPoints = points ? ([["A", points.pickup], ["B", points.destination]] as const).filter(([, point]) => point?.precision === "district").map(([letter]) => letter) : [];
  const pickupShown = shownLeg(pickupRead, toAEstimate);
  const destinationShown = shownLeg(destinationRead, tripEstimate);
  const rate = tripRate(offer.farePence, pickupShown, destinationShown, goodRatePence);
  const rideMinutes = pickupShown.minutes !== null && destinationShown.minutes !== null ? pickupShown.minutes + destinationShown.minutes : null;
  const day = dayLog ? ifAccepted(dayLog, offer, rideMinutes, offer.isDummy ? Date.now() : Date.parse(offer.capturedAt)) : null;
  const lanePickup = lanes.pickup ? avoidLanesLeg(pickupShown, lanes.pickup) : null;
  const laneDestination = lanes.destination ? avoidLanesLeg(destinationShown, lanes.destination) : null;
  const pickupPoint = points?.pickup ?? null;
  const approximateNote = roughPoints.length ? `${roughPoints.join(" and ")} approximate (no full postcode on the card)` : null;

  return (
    <section className={`offer-onmap${warnings.length ? " has-warning" : ""}`} aria-label="Live offer" role="status">
      {warnings.length > 0 && (
        <div className="offer-onmap-warnings" role="alert">
          {warnings.map((label) => <strong key={label}>⚠ {label}</strong>)}
        </div>
      )}
      <div className="offer-onmap-boxes">
        <div><small>Pickup</small><LegValue text={shownText(pickupShown)} /></div>
        <div><small>Destination</small><LegValue text={shownText(destinationShown)} /></div>
        <div className="total"><small>Trip</small><LegValue text={totalLegText(pickupShown, destinationShown)} /></div>
        <div className={`rate${rate ? (rate.good ? " good" : " poor") : ""}`}><small>Per mile</small><b>{rate ? `${rate.estimated ? "≈ " : ""}${formatPounds(rate.pencePerMile)}` : "–"}</b></div>
        <div className="fare"><small>Fare</small><b>{formatPounds(offer.farePence)}</b></div>
        <button type="button" className="offer-onmap-hide" aria-label="Hide offer" onClick={() => onHideRef.current()}>×</button>
        {displaySeconds !== null && <i className="offer-onmap-timer" style={{ animationDuration: `${Math.max(1, displaySeconds)}s` }} key={`${offer.id}-${displaySeconds}`} />}
      </div>
      {day && (
        <div className="offer-onmap-day">
          <small>If accepted</small>
          <span>Today <b>{formatPounds(day.totalPence)}</b></span>
          <span>Per hour <b>{day.pencePerHour === null ? "–" : formatPounds(day.pencePerHour)}</b></span>
        </div>
      )}
      {avoidLanes && (
        <div className="offer-onmap-lanes" aria-label="Avoiding narrow lanes">
          <small>Avoid lanes</small>
          {lanes.state === "failed" ? <span>Not available for this ride</span> : (
            <>
              <span>Pickup <b>{lanes.pickup ? laneLegText(pickupShown, lanes.pickup) : lanes.state === "checking" ? "…" : "–"}</b></span>
              <span>Destination <b>{lanes.destination ? laneLegText(destinationShown, lanes.destination) : lanes.state === "checking" ? "…" : "–"}</b></span>
              <span>Trip <b>{lanePickup && laneDestination ? totalLegText(lanePickup, laneDestination) : lanes.state === "checking" ? "…" : "–"}</b></span>
            </>
          )}
          {onNavigate && (
            <button
              type="button"
              disabled={!pickupPoint}
              onClick={() => { if (pickupPoint) onNavigate(stopsFromPoints(offer, pickupPoint, points?.destination ?? null)); }}
            >Navigate to A</button>
          )}
        </div>
      )}
      <p className="offer-onmap-note">
        {status.kind === "locating" && "Locating A and B…"}
        {status.kind === "unplaced" && `Could not place ${points?.pickup ? "B" : points?.destination ? "A" : "A or B"}`}
        {status.kind === "straight" && "Route unavailable · straight line"}
        {status.kind === "route" && approximateNote}
      </p>
    </section>
  );
}
