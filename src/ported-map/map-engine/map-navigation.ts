import type maplibregl from "maplibre-gl";
import type { CalculatedRoute } from "../lib/routing";
import { dynamicZoom, type Point } from "../lib/driving.ts";
import type { ActiveRoute, VehicleFix } from "./config";

export function followZoomTarget(settings: { autoZoom: boolean }, speedMph: number, manualZoom: number | null, currentZoom: number): number {
  if (manualZoom !== null) return manualZoom;
  if (!settings.autoZoom) return currentZoom;
  const suggested = dynamicZoom(speedMph);
  return Math.abs(suggested - currentZoom) < 0.15 ? currentZoom : suggested;
}

export function fitUrbanArea(map: maplibregl.Map, centre: Point, radiusMiles = 10): number {
  const canvas = map.getCanvas();
  const pad = 70;
  const innerWidth = Math.max(10, canvas.clientWidth - pad * 2);
  const innerHeight = Math.max(10, canvas.clientHeight - pad * 2);
  const diameterMetres = radiusMiles * 1_609.344 * 2;
  const metresPerPixelAtEquatorZoom0 = 40_075_016.686 / 256;
  const metresPerPixelZoom0 = metresPerPixelAtEquatorZoom0 * Math.cos(centre.latitude * Math.PI / 180);
  const widthLimitedZoom = Math.log2(metresPerPixelZoom0 * innerWidth / diameterMetres);
  const heightLimitedZoom = Math.log2(metresPerPixelZoom0 * innerHeight / diameterMetres);
  const zoom = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), Math.min(widthLimitedZoom, heightLimitedZoom)));
  map.jumpTo({ center: [centre.longitude, centre.latitude], zoom, bearing: map.getBearing(), pitch: map.getPitch() });
  return zoom;
}

let areaView: { center: [number, number]; zoom: number; bearing: number; pitch: number; fitted: number } | null = null;
let areaViewActive = false;
const areaViewListeners = new Set<() => void>();

export function subscribeAreaView(listener: () => void): () => void {
  areaViewListeners.add(listener);
  return () => {
    areaViewListeners.delete(listener);
  };
}

export function getAreaViewActive(): boolean {
  return areaViewActive;
}

function publishAreaView() {
  for (const listener of areaViewListeners) listener();
}

export function toggleAreaView(map: maplibregl.Map, centre: Point, radiusMiles = 10): number | null {
  if (areaView !== null && Math.abs(map.getZoom() - areaView.fitted) < 0.6) {
    const v = areaView;
    areaView = null;
    areaViewActive = false;
    publishAreaView();
    map.jumpTo({ center: v.center, zoom: v.zoom, bearing: v.bearing, pitch: v.pitch });
    return null;
  }
  const c = map.getCenter();
  const zoom = map.getZoom();
  const bearing = map.getBearing();
  const pitch = map.getPitch();
  const fitted = fitUrbanArea(map, centre, radiusMiles);
  areaView = { center: [c.lng, c.lat], zoom, bearing, pitch, fitted };
  areaViewActive = true;
  publishAreaView();
  return fitted;
}

const ROAD_LABEL_LAYERS = ["road-name-smart", "road-name", "route-motorway", "route-a", "route-b"];
const ARRIVAL_TIME_FORMATTER = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

export function distanceKm(a: Point, b: Point) {
  const lat = (a.latitude + b.latitude) / 2 * Math.PI / 180;
  const x = (a.longitude - b.longitude) * Math.cos(lat) * 111.32;
  const y = (a.latitude - b.latitude) * 110.574;
  return Math.hypot(x, y);
}

export function mapCentre(map: maplibregl.Map): Point {
  const canvas = map.getCanvas();
  const centre = map.unproject([canvas.clientWidth / 2, canvas.clientHeight / 2]);
  return { latitude: centre.lat, longitude: centre.lng };
}

export function bearingBetween(a: Point, b: Point) {
  const latitudeDelta = (b.latitude - a.latitude) * Math.PI / 180;
  const longitudeDelta = (b.longitude - a.longitude) * Math.PI / 180;
  const y = Math.sin(longitudeDelta) * Math.cos(b.latitude * Math.PI / 180);
  const x = Math.cos(a.latitude * Math.PI / 180) * Math.sin(b.latitude * Math.PI / 180)
    - Math.sin(a.latitude * Math.PI / 180) * Math.cos(b.latitude * Math.PI / 180) * Math.cos(longitudeDelta);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

export function headingDifference(fromDegrees: number, toDegrees: number) {
  return (fromDegrees - toDegrees + 540) % 360 - 180;
}

export type VisibleLandmark = {
  id: string;
  name: string;
  category: string;
  priority: number;
  latitude: number;
  longitude: number;
  miles: number;
  relativeDegrees: number;
  score: number;
};

const PRIORITY_WEIGHT = 1.1;
const DISTANCE_WEIGHT = 0.55;
const ALIGNMENT_WEIGHT = 0.35;

const KEEP_CONE_DEGREES = 72;
const ROUTE_CORRIDOR_METRES = 70;
const MAX_MILES = 1.25;
const MAX_CROSS_TRACK_SAME_ROAD_METRES = 135;
const MAX_CROSS_TRACK_UNNAMED_METRES = 42;

export const LANDMARK_CHIP_LIMIT = 24;
const LANDMARK_MIN_SPACING_METRES = 38;

function normalizeRoadTokens(label: string): { full: string; withoutRef: string; refs: string[] } {
  const cleaned = label.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const refs = cleaned.match(/\b([abm]\d{1,4}(?:\s*m)?)\b/g)?.map((r) => r.replace(/\s+/g, "")) ?? [];
  const withoutRef = cleaned.replace(/\b([abm]\d{1,4}(?:\s*m)?)\b/g, " ").replace(/\s+/g, " ").trim();
  return { full: cleaned, withoutRef, refs };
}

export function matchesRoadOfTravel(
  currentRoad: string | null,
  landmark: { roadName?: string | null; roadCandidates?: string[] },
): boolean {
  if (!currentRoad) return false;
  const candidates = new Set<string>();
  if (landmark.roadName) candidates.add(landmark.roadName);
  if (Array.isArray(landmark.roadCandidates)) {
    for (const candidate of landmark.roadCandidates) {
      if (candidate) candidates.add(candidate);
    }
  }
  if (candidates.size === 0) return false;

  const target = normalizeRoadTokens(currentRoad);
  for (const rawCandidate of candidates) {
    const cand = normalizeRoadTokens(rawCandidate);
    if (!cand.full) continue;
    if (cand.full === target.full) return true;
    if (target.withoutRef.length >= 4 && cand.withoutRef.length >= 4) {
      if (target.withoutRef === cand.withoutRef) return true;
      if (target.withoutRef.includes(cand.withoutRef) || cand.withoutRef.includes(target.withoutRef)) return true;
    }
    if (target.refs.length > 0 && cand.refs.some((r) => target.refs.includes(r))) {
      return true;
    }
  }
  return false;
}

function trackOffsetsMetres(fix: Point & { bearing: number }, target: Point) {
  const totalMetres = distanceKm(fix, target) * 1000;
  const relDeg = headingDifference(bearingBetween(fix, target), fix.bearing);
  const relRad = relDeg * Math.PI / 180;
  return {
    totalMetres,
    relativeDegrees: relDeg,
    alongTrackMetres: totalMetres * Math.cos(relRad),
    crossTrackMetres: Math.abs(totalMetres * Math.sin(relRad)),
  };
}

export function landmarksAhead(
  fix: VehicleFix,
  landmarks: Array<{
    id: string;
    name: string;
    category: string;
    priority: number;
    latitude: number;
    longitude: number;
    roadName?: string | null;
    roadCandidates?: string[];
  }>,
  limit = LANDMARK_CHIP_LIMIT,
  coneDegrees = 32,
  maxMiles = MAX_MILES,
  minimumSpacingMetres = LANDMARK_MIN_SPACING_METRES,
  route: Pick<CalculatedRoute, "geometry"> | null = null,
  roadName: string | null = null,
) {
  const stationary = fix.speedMph < 5;
  const effectiveConeDegrees = stationary ? 75 : coneDegrees;
  const visible: VisibleLandmark[] = [];

  for (const landmark of landmarks) {
    const miles = distanceKm(fix, landmark) * 0.621371;
    if (miles > maxMiles) continue;

    const { totalMetres, relativeDegrees, alongTrackMetres, crossTrackMetres } = trackOffsetsMetres(fix, landmark);
    const absAngle = Math.abs(relativeDegrees);

    if (route !== null) {
      if (distanceFromRouteMetres(route, landmark) > ROUTE_CORRIDOR_METRES) continue;
      if (!stationary && absAngle > 70) continue;
    } else {
      const closeCone = totalMetres < 110 ? Math.max(effectiveConeDegrees, 52) : effectiveConeDegrees;
      if (absAngle > closeCone) continue;
      if (!stationary && alongTrackMetres < 8) continue;

      const hasLandmarkRoadInfo = Boolean(landmark.roadName || (landmark.roadCandidates && landmark.roadCandidates.length > 0));
      if (roadName !== null) {
        const onSameRoad = matchesRoadOfTravel(roadName, landmark);
        if (hasLandmarkRoadInfo) {
          if (!onSameRoad) continue;
          if (crossTrackMetres > MAX_CROSS_TRACK_SAME_ROAD_METRES) continue;
        } else {
          if (crossTrackMetres > MAX_CROSS_TRACK_UNNAMED_METRES) continue;
        }
      } else {
        if (crossTrackMetres > MAX_CROSS_TRACK_UNNAMED_METRES) continue;
      }
    }

    const distanceScore = (1 - miles / maxMiles) * DISTANCE_WEIGHT;
    const alignmentScore = (1 - Math.min(1, absAngle / Math.max(1, effectiveConeDegrees))) * ALIGNMENT_WEIGHT;
    const score = (4 - landmark.priority) * PRIORITY_WEIGHT + distanceScore + alignmentScore;
    visible.push({ ...landmark, miles, relativeDegrees, score });
  }

  visible.sort((left, right) => {
    const distanceOrder = left.miles - right.miles;
    const scoreOrder = right.score - left.score;
    if (Math.abs(scoreOrder) > 0.25) return scoreOrder;
    if (distanceOrder !== 0) return distanceOrder;
    return left.id.localeCompare(right.id);
  });

  const minimumSpacingKm = minimumSpacingMetres / 1000;
  const selected: VisibleLandmark[] = [];
  for (const candidate of visible) {
    if (selected.length >= limit) break;
    const overlaps = selected.some((kept) => distanceKm(candidate, kept) < minimumSpacingKm);
    if (overlaps) continue;
    selected.push(candidate);
  }
  return selected;
}

export function stickyLandmarksAhead(
  fix: VehicleFix,
  landmarks: Array<{
    id: string;
    name: string;
    category: string;
    priority: number;
    latitude: number;
    longitude: number;
    roadName?: string | null;
    roadCandidates?: string[];
  }>,
  previous: VisibleLandmark[],
  limit = LANDMARK_CHIP_LIMIT,
  route: Pick<CalculatedRoute, "geometry"> | null = null,
  roadName: string | null = null,
) {
  const ranked = landmarksAhead(fix, landmarks, Infinity, 32, MAX_MILES, LANDMARK_MIN_SPACING_METRES, route, roadName);
  const rankedById = new Map(ranked.map((landmark) => [landmark.id, landmark]));
  const knownById = new Map(landmarks.map((landmark) => [landmark.id, landmark]));
  const keepConeDegrees = fix.speedMph < 5 ? 85 : KEEP_CONE_DEGREES;
  const kept: VisibleLandmark[] = [];
  const keptIds = new Set<string>();

  for (const prev of previous) {
    if (kept.length >= limit) break;
    const landmark = knownById.get(prev.id);
    if (!landmark) continue;
    const miles = distanceKm(fix, landmark) * 0.621371;
    if (miles > MAX_MILES) continue;

    if (route !== null) {
      if (distanceFromRouteMetres(route, landmark) > ROUTE_CORRIDOR_METRES) continue;
    } else if (roadName !== null) {
      const hasRoadInfo = Boolean(landmark.roadName || (landmark.roadCandidates && landmark.roadCandidates.length > 0));
      if (hasRoadInfo && !matchesRoadOfTravel(roadName, landmark)) continue;
    }

    const { relativeDegrees, crossTrackMetres } = trackOffsetsMetres(fix, landmark);
    if (Math.abs(relativeDegrees) > keepConeDegrees) continue;
    if (route === null && crossTrackMetres > MAX_CROSS_TRACK_SAME_ROAD_METRES) continue;

    const current = rankedById.get(prev.id) ?? {
      ...landmark,
      miles,
      relativeDegrees,
      score:
        (4 - landmark.priority) * PRIORITY_WEIGHT +
        (1 - miles / MAX_MILES) * DISTANCE_WEIGHT +
        (1 - Math.min(1, Math.abs(relativeDegrees) / keepConeDegrees)) * ALIGNMENT_WEIGHT,
    };
    kept.push(current);
    keptIds.add(current.id);
  }

  for (const candidate of ranked) {
    if (kept.length >= limit) break;
    if (keptIds.has(candidate.id)) continue;
    if (kept.some((keptLandmark) => distanceKm(candidate, keptLandmark) < LANDMARK_MIN_SPACING_METRES / 1000)) continue;
    kept.push(candidate);
    keptIds.add(candidate.id);
  }
  return kept;
}

export function liveRouteProgress(route: ActiveRoute, position: Point, now: number) {
  const coordinates = route.geometry.coordinates;
  let totalGeometryKm = 0;
  let completedGeometryKm = 0;
  let closestDistanceKm = Number.POSITIVE_INFINITY;
  let distanceBeforeSegmentKm = 0;
  const latitudeScale = Math.cos(position.latitude * Math.PI / 180);
  const point = { x: position.longitude * latitudeScale, y: position.latitude };

  for (let index = 1; index < coordinates.length; index += 1) {
    const previous = { latitude: coordinates[index - 1][1], longitude: coordinates[index - 1][0] };
    const next = { latitude: coordinates[index][1], longitude: coordinates[index][0] };
    const segmentKm = distanceKm(previous, next);
    totalGeometryKm += segmentKm;
    const start = { x: previous.longitude * latitudeScale, y: previous.latitude };
    const end = { x: next.longitude * latitudeScale, y: next.latitude };
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const denominator = dx * dx + dy * dy;
    const fraction = denominator === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / denominator));
    const projected = { x: start.x + fraction * dx, y: start.y + fraction * dy };
    const separationKm = Math.hypot((point.x - projected.x) * 111.32, (point.y - projected.y) * 110.574);
    if (separationKm < closestDistanceKm) {
      closestDistanceKm = separationKm;
      completedGeometryKm = distanceBeforeSegmentKm + segmentKm * fraction;
    }
    distanceBeforeSegmentKm += segmentKm;
  }

  const completedFraction = totalGeometryKm > 0 ? Math.max(0, Math.min(1, completedGeometryKm / totalGeometryKm)) : 0;
  const remainingMiles = Math.max(0, route.distanceMiles * (1 - completedFraction));
  const remainingMinutes = remainingMiles < 0.05 ? 0 : Math.max(1, Math.ceil(route.durationMinutes * (remainingMiles / Math.max(route.distanceMiles, 0.01))));
  const arrivalTime = ARRIVAL_TIME_FORMATTER.format(new Date(now + remainingMinutes * 60_000));
  return { remainingMiles, remainingMinutes, arrivalTime };
}

export function vehicleScreenOffset(map: maplibregl.Map): [number, number] {
  return [0, Math.round(map.getContainer().clientHeight * 0.15)];
}

export function positionVehicleMarker(map: maplibregl.Map, vehicle: HTMLDivElement, fix: VehicleFix, anchored: boolean) {
  const container = map.getContainer();
  const point = anchored
    ? { x: container.clientWidth / 2, y: container.clientHeight * 0.65 }
    : map.project([fix.longitude, fix.latitude]);
  vehicle.style.left = `${point.x}px`;
  vehicle.style.top = `${point.y}px`;
  vehicle.style.transform = `translate(-50%, -50%) rotate(${fix.bearing - map.getBearing()}deg)`;
}

function distanceToSegment(point: { x: number; y: number }, start: { x: number; y: number }, end: { x: number; y: number }) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (dx === 0 && dy === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const fraction = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - (start.x + fraction * dx), point.y - (start.y + fraction * dy));
}

export function roadFeatureLabel(feature: { properties: Record<string, unknown> | null }) {
  const properties = feature.properties as Record<string, unknown> | null;
  const ref = typeof properties?.ref === "string" ? properties.ref : "";
  const name = typeof properties?.name_en === "string" ? properties.name_en : typeof properties?.name === "string" ? properties.name : "";
  return ref && name && !name.includes(ref) ? `${ref} ${name}` : name || ref || null;
}

export function nearestNamedRoad(map: maplibregl.Map, point: Point) {
  return nearestRoadLabelNear(map, point, 16);
}

export function nearestRoadLabelNear(map: maplibregl.Map, point: Point, bufferPixels = 40) {
  const target = map.project([point.longitude, point.latitude]);
  const labelLayers = ROAD_LABEL_LAYERS.filter((id) => Boolean(map.getLayer(id)));
  if (labelLayers.length) {
    const directlyUnderPointer = map.queryRenderedFeatures(target, { layers: labelLayers });
    const directName = directlyUnderPointer.map(roadFeatureLabel).find(Boolean);
    if (directName) return directName;
    const labelsNearPointer = map.queryRenderedFeatures(
      [[target.x - bufferPixels, target.y - bufferPixels], [target.x + bufferPixels, target.y + bufferPixels]],
      { layers: labelLayers },
    );
    const nearbyName = labelsNearPointer.map(roadFeatureLabel).find(Boolean);
    if (nearbyName) return nearbyName;
  }
  let nearest: { label: string; distance: number } | null = null;
  for (const feature of map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation_name" })) {
    const label = roadFeatureLabel(feature);
    if (!label || (feature.geometry.type !== "LineString" && feature.geometry.type !== "MultiLineString")) continue;
    const geometry = feature.geometry as { type: "LineString" | "MultiLineString"; coordinates: [number, number][] | [number, number][][] };
    const lines = geometry.type === "LineString" ? [geometry.coordinates as [number, number][]] : geometry.coordinates as [number, number][][];
    let featureDistance = Number.POSITIVE_INFINITY;
    for (const line of lines) {
      for (let index = 1; index < line.length; index += 1) {
        featureDistance = Math.min(featureDistance, distanceToSegment(target, map.project(line[index - 1]), map.project(line[index])));
      }
    }
    if (!nearest || featureDistance < nearest.distance) nearest = { label, distance: featureDistance };
  }
  return nearest && nearest.distance <= 56 ? nearest.label : null;
}

export function nearestLocality(map: maplibregl.Map, point: Point) {
  const priorities: Record<string, number> = { city: 0, town: 1, village: 2, borough: 3, suburb: 4, quarter: 5, neighbourhood: 6 };
  let best: { name: string; score: number } | null = null;
  for (const feature of map.querySourceFeatures("openmaptiles", { sourceLayer: "place" })) {
    const geometry = feature.geometry as { type?: string; coordinates?: number[] };
    if (geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) continue;
    const properties = feature.properties as Record<string, unknown> | null;
    const name = typeof properties?.name_en === "string" ? properties.name_en : typeof properties?.name === "string" ? properties.name : "";
    const localityClass = typeof properties?.class === "string" ? properties.class : "";
    if (!name || priorities[localityClass] === undefined) continue;
    const candidate = { latitude: geometry.coordinates[1], longitude: geometry.coordinates[0] };
    const score = distanceKm(point, candidate) + priorities[localityClass] * 1.5;
    if (!best || score < best.score) best = { name, score };
  }
  return best?.name ?? null;
}

export function distanceFromRouteMetres(route: Pick<CalculatedRoute, "geometry">, point: Point) {
  let nearestMetres = Number.POSITIVE_INFINITY;
  const latitudeScale = Math.cos(point.latitude * Math.PI / 180);
  const fixed = { x: point.longitude * latitudeScale, y: point.latitude };
  const coordinates = route.geometry.coordinates;
  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1];
    const end = coordinates[index];
    const startX = start[0] * latitudeScale;
    const endX = end[0] * latitudeScale;
    const dx = endX - startX;
    const dy = end[1] - start[1];
    const denominator = dx * dx + dy * dy;
    const fraction = denominator === 0 ? 0 : Math.max(0, Math.min(1, ((fixed.x - startX) * dx + (fixed.y - start[1]) * dy) / denominator));
    const projected = { x: startX + fraction * dx, y: start[1] + fraction * dy };
    const metres = Math.hypot((fixed.x - projected.x) * 111_320, (fixed.y - projected.y) * 110_574);
    if (metres < nearestMetres) nearestMetres = metres;
  }
  return nearestMetres;
}
