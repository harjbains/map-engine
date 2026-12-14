import { useEffect, useRef, useState } from "react";
import { BIRMINGHAM_POSTCODES } from "../lib/birmingham-postcodes";

type Props = { latitude: number | null; longitude: number | null; hidden?: boolean };
type Found = { code: string; area: string };

const LOOKUP_MIN_MOVE_METRES = 120;
const LOOKUP_MIN_INTERVAL_MS = 4000;

function metresBetween(aLat: number, aLon: number, bLat: number, bLon: number) {
  const dLat = (bLat - aLat) * 111_320;
  const dLon = (bLon - aLon) * 111_320 * Math.cos(aLat * Math.PI / 180);
  return Math.hypot(dLat, dLon);
}

// Offline fallback only: nearest outward-code centre. Approximate, and only knows B/WV/DY/CV.
function nearestCentre(latitude: number, longitude: number): Found {
  const lonScale = Math.cos(latitude * Math.PI / 180);
  let best = BIRMINGHAM_POSTCODES[0];
  let bestDistance = Infinity;
  for (const postcode of BIRMINGHAM_POSTCODES) {
    const dLat = postcode.latitude - latitude;
    const dLon = (postcode.longitude - longitude) * lonScale;
    const distance = dLat * dLat + dLon * dLon;
    if (distance < bestDistance) { bestDistance = distance; best = postcode; }
  }
  return { code: best.code, area: best.areas.replaceAll(" · ", " • ") };
}

// Real lookup: the outward code of the nearest actual postcode to the GPS position.
async function lookupPostcode(latitude: number, longitude: number, signal: AbortSignal): Promise<Found | null> {
  const url = `https://api.postcodes.io/postcodes?lon=${longitude.toFixed(6)}&lat=${latitude.toFixed(6)}&limit=1&radius=1000`;
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  const body = await response.json() as { result?: { outcode?: string; admin_ward?: string }[] | null };
  const hit = body.result?.[0];
  if (!hit?.outcode) return null;
  return { code: hit.outcode, area: hit.admin_ward ?? "" };
}

/**
 * Large translucent postcode shown either side of the vehicle. It is fixed to the
 * screen (not the map), so it always floats beside the road being driven.
 * The postcode comes from the vehicle's GPS position, not from the map view.
 */
export function PostcodeWatermark({ latitude, longitude, hidden = false }: Props) {
  const [online, setOnline] = useState<Found | null>(null);
  const lastLookup = useRef<{ lat: number; lon: number; at: number } | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => {
    if (latitude === null || longitude === null) return;
    const last = lastLookup.current;
    const now = Date.now();
    if (last && (now - last.at < LOOKUP_MIN_INTERVAL_MS || metresBetween(last.lat, last.lon, latitude, longitude) < LOOKUP_MIN_MOVE_METRES)) return;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    lastLookup.current = { lat: latitude, lon: longitude, at: now };
    lookupPostcode(latitude, longitude, controller.signal)
      .then((found) => { if (found && !controller.signal.aborted) setOnline(found); })
      .catch(() => { /* offline or blocked: keep the last answer / fallback */ });
  }, [latitude, longitude]);

  useEffect(() => () => inFlight.current?.abort(), []);

  if (latitude === null || longitude === null) return null;
  const shown = online ?? nearestCentre(latitude, longitude);
  return (
    <div className="postcode-watermark" aria-hidden="true" style={hidden ? { display: "none" } : undefined}>
      <span className="postcode-watermark-left"><b>{shown.code}</b><small>{shown.area}</small></span>
      <span className="postcode-watermark-right"><b>{shown.code}</b><small>{shown.area}</small></span>
    </div>
  );
}
