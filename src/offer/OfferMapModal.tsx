import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { styleJsonUrl } from "../ported-map/lib/mapbox-client";
import { mapResourceUrl } from "../ported-map/lib/map-resource-url";
import { calculateRoute } from "../ported-map/lib/routing";
import { correctOcrPostcode, postcodeFromText, resolveOfferPostcode, straightLineMiles, type ResolvedPoint } from "./offer-location.js";
import { formatLeg, formatPounds, offerRates } from "./offer-metrics.js";
import type { OfferLocation, OfferSnapshot } from "./types.js";
import "../dashboard/uber-panels.css";
import "./offer-modal.css";

type RouteStatus =
  | { kind: "locating" }
  | { kind: "route"; miles: number; minutes: number }
  | { kind: "straight"; miles: number }
  | { kind: "unplaced" };

const ROUTE_SOURCE = "offer-route";
const EMPTY_LINE = { type: "FeatureCollection", features: [] } as const;

function pinElement(letter: string, tone: "pickup" | "destination") {
  const element = document.createElement("div");
  element.className = `offer-pin ${tone}`;
  element.textContent = letter;
  return element;
}

function whenStyleReady(map: maplibregl.Map) {
  return map.isStyleLoaded() ? Promise.resolve() : new Promise<void>((resolve) => map.once("load", () => resolve()));
}

function drawLine(map: maplibregl.Map, coordinates: [number, number][], dashed: boolean) {
  if (!map.getSource(ROUTE_SOURCE)) {
    map.addSource(ROUTE_SOURCE, { type: "geojson", data: EMPTY_LINE as never });
    map.addLayer({ id: "offer-route-casing", type: "line", source: ROUTE_SOURCE, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#03131d", "line-width": 11, "line-opacity": 0.85 } });
    map.addLayer({ id: "offer-route-line", type: "line", source: ROUTE_SOURCE, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1fbfff", "line-width": 6 } });
  }
  (map.getSource(ROUTE_SOURCE) as maplibregl.GeoJSONSource).setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });
  map.setPaintProperty("offer-route-line", "line-dasharray", dashed ? [1.5, 1.5] : [1, 0]);
}

async function placeLocation(location: OfferLocation, signal: AbortSignal): Promise<ResolvedPoint | null> {
  if (typeof location.lat === "number" && typeof location.lon === "number") return { latitude: location.lat, longitude: location.lon, precision: "postcode" };
  const postcode = displayPostcode(location);
  if (!postcode) return null;
  return resolveOfferPostcode(postcode, signal).catch(() => null);
}

/** The postcode to show and place: as sent (OCR-corrected), or read from the end of the address line. */
function displayPostcode(location: OfferLocation): string | null {
  if (location.postcode) return correctOcrPostcode(location.postcode) ?? location.postcode.toUpperCase();
  return postcodeFromText(location.name);
}

function precisionNote(point: ResolvedPoint | null) {
  if (!point) return "Postcode not found";
  if (point.precision === "retired-postcode") return "Retired postcode, placed at its old position";
  if (point.precision === "district") return "Approximate: district centre";
  return null;
}

function cardLabel(offer: OfferSnapshot) {
  if (offer.cardType === "BLUE") return "BLUE CARD";
  if (offer.cardType === "BLACK") return "BLACK CARD";
  return "CARD TYPE UNKNOWN";
}

export function OfferMapModal({ offer, live = false, onClose, onNext }: { offer: OfferSnapshot; live?: boolean; onClose: () => void; onNext?: () => void }) {
  const mapNode = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [status, setStatus] = useState<RouteStatus>({ kind: "locating" });
  const [points, setPoints] = useState<{ pickup: ResolvedPoint | null; destination: ResolvedPoint | null } | null>(null);
  const rates = offerRates(offer);

  useEffect(() => {
    if (!mapNode.current) return;
    const map = new maplibregl.Map({
      container: mapNode.current,
      style: styleJsonUrl(),
      transformRequest: (url) => ({ url: mapResourceUrl(url, window.location.origin, import.meta.env.DEV) }),
      center: [-2.0, 52.48],
      zoom: 9,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    mapRef.current = map;
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(mapNode.current);
    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const controller = new AbortController();
    const markers: maplibregl.Marker[] = [];
    setStatus({ kind: "locating" });
    setPoints(null);

    void (async () => {
      const [pickup, destination] = await Promise.all([
        placeLocation(offer.pickup, controller.signal),
        placeLocation(offer.destination, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      setPoints({ pickup, destination });
      await whenStyleReady(map);
      if (controller.signal.aborted) return;

      const bounds = new maplibregl.LngLatBounds();
      if (pickup) {
        markers.push(new maplibregl.Marker({ element: pinElement("A", "pickup") }).setLngLat([pickup.longitude, pickup.latitude]).addTo(map));
        bounds.extend([pickup.longitude, pickup.latitude]);
      }
      if (destination) {
        markers.push(new maplibregl.Marker({ element: pinElement("B", "destination") }).setLngLat([destination.longitude, destination.latitude]).addTo(map));
        bounds.extend([destination.longitude, destination.latitude]);
      }
      if (!pickup || !destination) {
        (map.getSource(ROUTE_SOURCE) as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_LINE as never);
        if (!bounds.isEmpty()) map.jumpTo({ center: bounds.getCenter(), zoom: 12 });
        setStatus({ kind: "unplaced" });
        return;
      }

      const padding = { top: 90, bottom: 60, left: 60, right: 60 };
      try {
        const route = await calculateRoute(pickup, { id: offer.id, name: offer.destination.name ?? "Destination", context: offer.destination.postcode ?? "", ...destination }, controller.signal);
        if (controller.signal.aborted) return;
        drawLine(map, route.geometry.coordinates, false);
        for (const coordinate of route.geometry.coordinates) bounds.extend(coordinate);
        setStatus({ kind: "route", miles: route.distanceMiles, minutes: route.durationMinutes });
      } catch {
        if (controller.signal.aborted) return;
        drawLine(map, [[pickup.longitude, pickup.latitude], [destination.longitude, destination.latitude]], true);
        setStatus({ kind: "straight", miles: straightLineMiles(pickup, destination) });
      }
      map.fitBounds(bounds, { padding, maxZoom: 15, duration: 0 });
    })();

    return () => {
      controller.abort();
      for (const marker of markers) marker.remove();
    };
    // Re-place only when a location changes, e.g. the destination arrives in a later frame.
  }, [offer.id, displayPostcode(offer.pickup), offer.pickup.lat, offer.pickup.lon, displayPostcode(offer.destination), offer.destination.lat, offer.destination.lon]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const pickupNote = points && precisionNote(points.pickup);
  const destinationNote = points && precisionNote(points.destination);

  return (
    <section className="uber-panel offer-modal" aria-label="Offer details">
      <header>
        <div>
          <small>{live ? "LIVE OFFER" : "INCOMING OFFER"}{offer.isDummy ? " (TEST)" : ""} · {cardLabel(offer)}{offer.riderRating ? ` · RIDER ★ ${offer.riderRating}` : ""}{live ? ` · ${new Date(offer.capturedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : ""}</small>
          <h1><span className="offer-fare">{formatPounds(offer.farePence)}</span> {offer.rideType && <span className="offer-type">{offer.rideType}</span>}</h1>
        </div>
        <button type="button" className="offer-close" aria-label="Close offer" onClick={onClose}>×</button>
      </header>

      <div className="offer-body">
        <div className="offer-details">
          <article className="offer-stop pickup">
            <i className="offer-badge pickup">A</i>
            <div>
              <small>PICKUP · {formatLeg(offer.pickupMinutes, offer.pickupMiles)}</small>
              <strong>{offer.pickup.name ?? "Address not read"}</strong>
              {offer.pickup.area && <span className="offer-area">{offer.pickup.area}</span>}
              {displayPostcode(offer.pickup) && <span className="offer-postcode">{displayPostcode(offer.pickup)}</span>}
              {pickupNote && <em>{pickupNote}</em>}
            </div>
          </article>

          <div className="offer-trip" aria-label="Trip">
            <span>TRIP</span>
            <strong>{formatLeg(offer.tripMinutes, offer.tripMiles)}</strong>
          </div>

          <article className="offer-stop destination">
            <i className="offer-badge destination">B</i>
            <div>
              <small>DESTINATION</small>
              <strong>{offer.destination.name ?? "Address not read"}</strong>
              {offer.destination.area && <span className="offer-area">{offer.destination.area}</span>}
              {displayPostcode(offer.destination) && <span className="offer-postcode">{displayPostcode(offer.destination)}</span>}
              {destinationNote && <em>{destinationNote}</em>}
            </div>
          </article>

          <div className="offer-trip offer-total" aria-label="Total">
            <span>TOTAL</span>
            <strong>{formatLeg(rates.totalMinutes, rates.totalMiles)}</strong>
          </div>

          <dl className="offer-rates">
            <div><dt>Per mile</dt><dd>{rates.pencePerMile === null ? "–" : formatPounds(rates.pencePerMile)}</dd></div>
            <div><dt>Per hour</dt><dd>{rates.pencePerHour === null ? "–" : formatPounds(rates.pencePerHour)}</dd></div>
          </dl>
        </div>

        <div className="offer-map-wrap">
          <div ref={mapNode} className="offer-map" />
          <p className="offer-map-status" role="status">
            {status.kind === "locating" && "Locating postcodes…"}
            {status.kind === "route" && `By road A → B: ${status.miles.toFixed(1)} mi · ${status.minutes} min`}
            {status.kind === "straight" && `Route unavailable · straight line ${status.miles.toFixed(1)} mi`}
            {status.kind === "unplaced" && "Could not place both postcodes"}
          </p>
        </div>
      </div>

      {onNext && (
        <footer>
          <button type="button" onClick={onNext} style={{ gridColumn: "1 / -1" }}>NEXT DUMMY OFFER</button>
        </footer>
      )}
    </section>
  );
}
