import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { calculateRoute } from "../ported-map/lib/routing";
import { displayPostcode, placeOfferLocation, straightLineMiles, type ResolvedPoint } from "./offer-location.js";
import { formatPounds, legText, totalLegText, type Leg } from "./offer-metrics.js";
import type { OfferSnapshot } from "./types.js";
import { setOfferRideView } from "./offer-warmup.js";
import "./offer-modal.css";
import "./offer-on-map.css";

const SOURCE = "live-offer-route";
const CASING = "live-offer-route-casing";
const LINE = "live-offer-route-line";
// Room for the Ride details button at the bottom and the postcode labels beside the pins; the top is measured from the trip boxes.
const PADDING = { top: 130, bottom: 110, left: 90, right: 120 };

/** Keeps A and B just below the trip boxes, wherever the boxes sit (higher on the clean screen). */
function fitPadding(map: maplibregl.Map, panel: HTMLElement | null) {
  if (!panel) return PADDING;
  const boxesBottom = panel.getBoundingClientRect().bottom - map.getContainer().getBoundingClientRect().top;
  return { ...PADDING, top: Math.max(70, Math.round(boxesBottom + 40)) };
}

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

type Status = { kind: "locating" } | { kind: "route"; miles: number } | { kind: "straight"; miles: number } | { kind: "unplaced" };
type CarPosition = { latitude: number; longitude: number };


function badges(offer: OfferSnapshot) {
  const list: string[] = [];
  if (offer.isReservation) list.push("RESERVATION");
  if (offer.isMultiStop) list.push(offer.stopCount && offer.stopCount > 0 ? `${offer.stopCount} STOP${offer.stopCount === 1 ? "" : "S"}` : "MULTI-STOP");
  return list;
}

/**
 * Draws a live offer on the main map: route from pickup (A) to destination (B),
 * zoomed out with area names, plus small boxes for Pickup (to A), Destination (A to B), the Trip total and fare.
 * Hides itself after `displaySeconds` (null: stays until hidden, used for the JOB button).
 */
export function OfferOnMap({ map, offer, displaySeconds, onHide, car = null, showPostcodes = true, darkMode = false }: { map: maplibregl.Map; showPostcodes?: boolean; offer: OfferSnapshot; displaySeconds: number | null; onHide: () => void; car?: CarPosition | null; darkMode?: boolean }) {
  const [status, setStatus] = useState<Status>({ kind: "locating" });
  const [tripEstimate, setTripEstimate] = useState<Leg | null>(null);
  const [toAEstimate, setToAEstimate] = useState<Leg | null>(null);
  const panelRef = useRef<HTMLElement>(null);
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
    // Village and suburb names while the job is shown (a paint change, so it is instant); at night the minor roads fade so the names stand out.
    setOfferRideView(map, true, darkMode);
    return () => setOfferRideView(map, false);
  }, [map, darkMode]);

  useEffect(() => () => removeRoute(map), [map]);

  const pickupPostcode = displayPostcode(offer.pickup);
  const destinationPostcode = displayPostcode(offer.destination);

  useEffect(() => {
    const controller = new AbortController();
    const markers: maplibregl.Marker[] = [];
    setStatus({ kind: "locating" });
    setTripEstimate(null);
    setToAEstimate(null);

    void (async () => {
      const [pickup, destination] = await Promise.all([
        placeOfferLocation(offer.pickup, controller.signal),
        placeOfferLocation(offer.destination, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      setPoints({ pickup, destination });
      const carNow = carRef.current;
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
      if (!pickup || !destination) {
        removeRoute(map);
        setStatus({ kind: "unplaced" });
        if (!bounds.isEmpty()) map.easeTo({ center: bounds.getCenter(), zoom: 11, bearing: 0, pitch: 0, duration: 600 });
        return;
      }
      // Zoom to A and B with a dashed line straight away; the road route replaces it when it arrives.
      drawRoute(map, [[pickup.longitude, pickup.latitude], [destination.longitude, destination.latitude]], true);
      const first = { west: bounds.getWest(), east: bounds.getEast(), south: bounds.getSouth(), north: bounds.getNorth() };
      map.stop();
      map.fitBounds(bounds, { padding: fitPadding(map, panelRef.current), maxZoom: 14, bearing: 0, pitch: 0, duration: 300 });
      try {
        const route = await calculateRoute(pickup, { id: offer.id, name: offer.destination.name ?? "Destination", context: destinationPostcode ?? "", ...destination }, controller.signal);
        if (controller.signal.aborted) return;
        drawRoute(map, route.geometry.coordinates, false);
        for (const coordinate of route.geometry.coordinates) bounds.extend(coordinate);
        setStatus({ kind: "route", miles: route.distanceMiles });
        setTripEstimate({ minutes: route.durationMinutes, miles: route.distanceMiles });
      } catch {
        if (controller.signal.aborted) return;
        drawRoute(map, [[pickup.longitude, pickup.latitude], [destination.longitude, destination.latitude]], true);
        setStatus({ kind: "straight", miles: straightLineMiles(pickup, destination) });
        setTripEstimate({ minutes: null, miles: straightLineMiles(pickup, destination) });
      }
      // Refit only if the road route runs outside the first view.
      const slackLon = Math.max(0.01, (first.east - first.west) * 0.25);
      const slackLat = Math.max(0.006, (first.north - first.south) * 0.25);
      if (bounds.getWest() < first.west - slackLon || bounds.getEast() > first.east + slackLon
        || bounds.getSouth() < first.south - slackLat || bounds.getNorth() > first.north + slackLat) {
        map.fitBounds(bounds, { padding: fitPadding(map, panelRef.current), maxZoom: 14, bearing: 0, pitch: 0, duration: 400 });
      }
    })();

    return () => {
      controller.abort();
      for (const marker of markers) marker.remove();
    };
    // Re-place only when a location changes, e.g. the destination arrives in a later frame.
  }, [map, offer.id, pickupPostcode, offer.pickup.lat, offer.pickup.lon, destinationPostcode, offer.destination.lat, offer.destination.lon, showPostcodes]);

  const warnings = badges(offer);
  const pickupRead = { minutes: offer.pickupMinutes, miles: offer.pickupMiles };
  const destinationRead = { minutes: offer.tripMinutes, miles: offer.tripMiles };
  const roughPoints = points ? ([["A", points.pickup], ["B", points.destination]] as const).filter(([, point]) => point?.precision === "district").map(([letter]) => letter) : [];
  const approximateNote = roughPoints.length ? `${roughPoints.join(" and ")} approximate (no full postcode on the card)` : null;

  return (
    <section ref={panelRef} className="offer-onmap" aria-label="Live offer" role="status">
      {warnings.length > 0 && (
        <div className="offer-onmap-warnings">
          {warnings.map((label) => <strong key={label}>⚠ {label}</strong>)}
        </div>
      )}
      <div className="offer-onmap-boxes">
        <div><small>Pickup</small><b>{legText(pickupRead, toAEstimate)}</b></div>
        <div><small>Destination</small><b>{legText(destinationRead, tripEstimate)}</b></div>
        <div className="total"><small>Trip</small><b>{totalLegText({ read: pickupRead, estimate: toAEstimate }, { read: destinationRead, estimate: tripEstimate })}</b></div>
        <div className="fare"><small>Fare</small><b>{formatPounds(offer.farePence)}</b></div>
        <button type="button" className="offer-onmap-hide" aria-label="Hide offer" onClick={() => onHideRef.current()}>×</button>
      </div>
      <p className="offer-onmap-note">
        {status.kind === "locating" && "Locating A and B…"}
        {status.kind === "unplaced" && `Could not place ${points?.pickup ? "B" : points?.destination ? "A" : "A or B"}`}
        {status.kind === "straight" && "Route unavailable · straight line"}
        {status.kind === "route" && approximateNote}
      </p>
      {displaySeconds !== null && <i className="offer-onmap-timer" style={{ animationDuration: `${Math.max(1, displaySeconds)}s` }} key={`${offer.id}-${displaySeconds}`} />}
    </section>
  );
}
