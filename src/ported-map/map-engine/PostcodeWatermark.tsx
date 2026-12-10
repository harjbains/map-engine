import { useRef } from "react";
import { BIRMINGHAM_POSTCODES } from "../lib/birmingham-postcodes";

type Props = { latitude: number | null; longitude: number | null };

// Nearest outward-code centre (e.g. "B44", "WV1"), approximate near district borders.
function nearestOutwardCode(latitude: number, longitude: number) {
  const lonScale = Math.cos(latitude * Math.PI / 180);
  let best = "";
  let bestDistance = Infinity;
  for (const postcode of BIRMINGHAM_POSTCODES) {
    const dLat = postcode.latitude - latitude;
    const dLon = (postcode.longitude - longitude) * lonScale;
    const distance = dLat * dLat + dLon * dLon;
    if (distance < bestDistance) { bestDistance = distance; best = postcode.code; }
  }
  return { code: best, distance: bestDistance };
}

/**
 * Large translucent postcode shown either side of the vehicle. It is fixed to the
 * screen (not the map), so it always floats beside the road being driven.
 */
export function PostcodeWatermark({ latitude, longitude }: Props) {
  const shown = useRef<string | null>(null);
  if (latitude === null || longitude === null) return null;
  const next = nearestOutwardCode(latitude, longitude);
  // Hysteresis: only switch when clearly inside the new district, so it does not flicker on a border.
  if (shown.current === null || shown.current === next.code) {
    shown.current = next.code;
  } else {
    const current = BIRMINGHAM_POSTCODES.find((postcode) => postcode.code === shown.current);
    const lonScale = Math.cos(latitude * Math.PI / 180);
    const currentDistance = current
      ? (current.latitude - latitude) ** 2 + ((current.longitude - longitude) * lonScale) ** 2
      : Infinity;
    if (next.distance < currentDistance * 0.8) shown.current = next.code;
  }
  const code = shown.current;
  const areas = (BIRMINGHAM_POSTCODES.find((postcode) => postcode.code === code)?.areas ?? "").replaceAll(" · ", " • ");
  return (
    <div className="postcode-watermark" aria-hidden="true">
      <span className="postcode-watermark-left"><b>{code}</b><small>{areas}</small></span>
      <span className="postcode-watermark-right"><b>{code}</b><small>{areas}</small></span>
    </div>
  );
}
