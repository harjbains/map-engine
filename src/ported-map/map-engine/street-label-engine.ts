import type maplibregl from "maplibre-gl";
import type { Feature, FeatureCollection, LineString } from "geojson";
import type { Point } from "../lib/driving";
import type { CalculatedRoute } from "../lib/routing";
import { bearingBetween, distanceKm, headingDifference, matchesRoadOfTravel } from "./map-navigation.ts";

export const SMART_ROAD_NAME_SOURCE = "smart-road-names";
export const SMART_ROAD_NAME_LAYER = "road-name-smart";

const EMPTY_COLLECTION: FeatureCollection<LineString> = { type: "FeatureCollection", features: [] };
const MIN_ROAD_LABEL_ZOOM = 12.8;
const JUNCTION_THRESHOLD_METRES = 32;
const LABEL_SLICE_HALF_PX = 105;
const MIN_RENDERABLE_LINE_PX = 115;
/**
 * MapLibre cuts each label's road slice at the tile edge plus this buffer, then centres the text on what is
 * left. A slice longer than the buffer therefore slid ("walked") along the road, or showed twice, near tile
 * edges. The buffer is wide and slices are capped well inside it (also after zooming in one level).
 */
const LABEL_TILE_BUFFER_PX = 512;
const MAX_SLICE_HALF_TILE_PX = 240;
const KEEP_MARGIN_PX = 24;

export type ScreenPoint = { x: number; y: number };
export type LabelAnchor = { lon: number; lat: number };

export type RawRoadSegment = {
  name: string;
  ref?: string | null;
  roadClass: string;
  coordinates: [number, number][];
};

export type StreetLabelDensityPreset = {
  label: string;
  maxLabels: number;
  minScreenGapPx: number;
  junctionGapPx: number;
  textPadding: number;
  allowMajor: boolean;
  allowSecondary: boolean;
  allowTertiary: boolean;
  allowLocal: boolean;
};

export function streetNameDensityLabel(density: number): string {
  const clamped = Math.max(0, Math.min(100, density));
  if (clamped <= 15) return "Junctions only";
  if (clamped <= 35) return "Minimal";
  if (clamped <= 60) return "Balanced";
  if (clamped <= 85) return "Detailed";
  return "All streets";
}

export function getDensityPreset(density: number): StreetLabelDensityPreset {
  const clamped = Math.max(0, Math.min(100, density));
  const t = clamped / 100;
  return {
    label: streetNameDensityLabel(clamped),
    maxLabels: Math.round(9 + t * 55),
    minScreenGapPx: Math.round(126 - t * 94),
    junctionGapPx: Math.round(64 - t * 34),
    textPadding: Number((14 - t * 11.5).toFixed(1)),
    allowMajor: clamped >= 10,
    allowSecondary: clamped >= 20,
    allowTertiary: clamped >= 35,
    allowLocal: clamped >= 50,
  };
}

function normalizeStreetKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function roadClassRank(roadClass: string): number {
  switch (roadClass) {
    case "motorway": return 0;
    case "trunk": return 1;
    case "primary": return 2;
    case "secondary": return 3;
    case "tertiary": return 4;
    case "residential":
    case "unclassified":
    case "living_street": return 5;
    case "minor": return 6;
    case "service": return 7;
    default: return 6;
  }
}

type Rect = { left: number; top: number; right: number; bottom: number };

function safeViewportRect(width: number, height: number): Rect {
  const padX = Math.min(52, Math.max(24, Math.round(width * 0.06)));
  const top = Math.min(76, Math.max(36, Math.round(height * 0.1)));
  const bottom = Math.max(top + 80, height - Math.min(104, Math.max(54, Math.round(height * 0.14))));
  const right = Math.max(padX + 80, width - padX);
  return { left: padX, top, right, bottom };
}

function insideRect(pt: ScreenPoint, rect: Rect): boolean {
  return pt.x >= rect.left && pt.x <= rect.right && pt.y >= rect.top && pt.y <= rect.bottom;
}

/** Liang-Barsky clip of a 2D segment against an axis-aligned rectangle. Returns [t0, t1] or null. */
function clipSegmentToRect(a: ScreenPoint, b: ScreenPoint, rect: Rect): [number, number] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;

  const p = [-dx, dx, -dy, dy];
  const q = [a.x - rect.left, rect.right - a.x, a.y - rect.top, rect.bottom - a.y];

  for (let i = 0; i < 4; i += 1) {
    const pi = p[i];
    const qi = q[i];
    if (pi === 0) {
      if (qi < 0) return null;
    } else {
      const r = qi / pi;
      if (pi < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  return t0 <= t1 ? [t0, t1] : null;
}

function pointToSegmentMetres(lon: number, lat: number, a: [number, number], b: [number, number], cosLat: number): number {
  const ax = (a[0] - lon) * 111_320 * cosLat;
  const ay = (a[1] - lat) * 110_574;
  const bx = (b[0] - lon) * 111_320 * cosLat;
  const by = (b[1] - lat) * 110_574;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(ax, ay);
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

type CorridorSegment = {
  a: [number, number];
  b: [number, number];
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
};

function buildCorridorSegments(lines: [number, number][][]): CorridorSegment[] {
  const out: CorridorSegment[] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i += 1) {
      const a = line[i - 1];
      const b = line[i];
      out.push({
        a,
        b,
        minLon: Math.min(a[0], b[0]),
        maxLon: Math.max(a[0], b[0]),
        minLat: Math.min(a[1], b[1]),
        maxLat: Math.max(a[1], b[1]),
      });
    }
  }
  return out;
}

function findJunctionWithCorridor(
  lines: [number, number][][],
  corridor: CorridorSegment[],
  cosLat: number,
): { point: [number, number]; distanceMetres: number } | null {
  if (corridor.length === 0) return null;
  const padLat = JUNCTION_THRESHOLD_METRES / 110_574;
  const padLon = JUNCTION_THRESHOLD_METRES / (111_320 * Math.max(0.2, cosLat));

  let bestDist = JUNCTION_THRESHOLD_METRES + 0.001;
  let bestPoint: [number, number] | null = null;

  for (const line of lines) {
    for (let i = 0; i < line.length; i += 1) {
      const pt = line[i];
      const lon = pt[0];
      const lat = pt[1];
      for (let c = 0; c < corridor.length; c += 1) {
        const seg = corridor[c];
        if (lon < seg.minLon - padLon || lon > seg.maxLon + padLon || lat < seg.minLat - padLat || lat > seg.maxLat + padLat) {
          continue;
        }
        const d = pointToSegmentMetres(lon, lat, seg.a, seg.b, cosLat);
        if (d < bestDist) {
          bestDist = d;
          bestPoint = pt;
          if (bestDist <= 3) return { point: bestPoint, distanceMetres: bestDist };
        }
      }
    }
  }

  return bestPoint ? { point: bestPoint, distanceMetres: bestDist } : null;
}

type ProjectedPolyline = {
  coords: [number, number][];
  screen: ScreenPoint[];
  cumPx: number[];
  totalPx: number;
};

function projectPolyline(coords: [number, number][], project: (lngLat: [number, number]) => ScreenPoint): ProjectedPolyline | null {
  if (coords.length < 2) return null;
  const screen: ScreenPoint[] = new Array(coords.length);
  const cumPx: number[] = new Array(coords.length);
  screen[0] = project(coords[0]);
  cumPx[0] = 0;
  for (let i = 1; i < coords.length; i += 1) {
    screen[i] = project(coords[i]);
    cumPx[i] = cumPx[i - 1] + Math.hypot(screen[i].x - screen[i - 1].x, screen[i].y - screen[i - 1].y);
  }
  const totalPx = cumPx[coords.length - 1];
  if (totalPx < 1) return null;
  return { coords, screen, cumPx, totalPx };
}

function interpolateAlongPolyline(
  poly: ProjectedPolyline,
  targetDistPx: number,
): { coord: [number, number]; screen: ScreenPoint } {
  const clamped = Math.max(0, Math.min(poly.totalPx, targetDistPx));
  for (let i = 1; i < poly.coords.length; i += 1) {
    const startPx = poly.cumPx[i - 1];
    const endPx = poly.cumPx[i];
    if (clamped <= endPx || i === poly.coords.length - 1) {
      const span = endPx - startPx;
      const t = span > 0 ? Math.max(0, Math.min(1, (clamped - startPx) / span)) : 0;
      const a = poly.coords[i - 1];
      const b = poly.coords[i];
      const sa = poly.screen[i - 1];
      const sb = poly.screen[i];
      return {
        coord: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        screen: { x: sa.x + (sb.x - sa.x) * t, y: sa.y + (sb.y - sa.y) * t },
      };
    }
  }
  const last = poly.coords.length - 1;
  return { coord: poly.coords[last], screen: poly.screen[last] };
}

/**
 * A slice of the road centred exactly on the anchor, so a line-center label sits on the anchor.
 * Near the end of a tile piece the short side is continued straight on; an off-centre slice made
 * labels slide along the road ("walk") whenever the zoom or the loaded tile pieces changed.
 */
function sliceCenteredPolyline(poly: ProjectedPolyline, anchorDistPx: number, zoom: number, halfWindowPx = LABEL_SLICE_HALF_PX): [number, number][] {
  const n = poly.coords.length;
  const anchorPx = Math.max(0, Math.min(poly.totalPx, anchorDistPx));
  const halfPx = Math.max(MIN_RENDERABLE_LINE_PX / 2, Math.min(halfWindowPx, Math.max(anchorPx, poly.totalPx - anchorPx)));

  // MapLibre's line-center puts the label at the middle of the line measured on the MAP, not on the
  // screen. With the map tilted (3D) the far half of a screen-symmetric slice covers more ground, so
  // the label sat off the anchor and slid along the road as the car moved. Measure the slice in map
  // distance instead, so its map middle is exactly the anchor at any tilt.
  const cosLat = Math.cos((poly.coords[0][1] * Math.PI) / 180);
  const cumM: number[] = new Array(n);
  cumM[0] = 0;
  for (let i = 1; i < n; i += 1) {
    const [a, b] = [poly.coords[i - 1], poly.coords[i]];
    cumM[i] = cumM[i - 1] + Math.hypot((b[0] - a[0]) * cosLat, b[1] - a[1]);
  }
  const totalM = cumM[n - 1];
  let seg = 1;
  while (seg < n - 1 && poly.cumPx[seg] < anchorPx) seg += 1;
  const segPx = poly.cumPx[seg] - poly.cumPx[seg - 1];
  const segM = cumM[seg] - cumM[seg - 1];
  const t = segPx > 0 ? Math.max(0, Math.min(1, (anchorPx - poly.cumPx[seg - 1]) / segPx)) : 0;
  const anchorM = cumM[seg - 1] + segM * t;
  const mPerPx = segPx > 0.5 && segM > 0 ? segM / segPx : totalM / poly.totalPx;
  // Map distances here are in degrees of latitude; one 512 px tile spans 360 * cosLat / 2^zoom of them.
  const maxHalfM = MAX_SLICE_HALF_TILE_PX * (360 * cosLat) / (512 * 2 ** Math.floor(zoom));
  const halfM = Math.min(halfPx * mPerPx, maxHalfM);
  const fromM = anchorM - halfM;
  const toM = anchorM + halfM;

  const pointAtM = (d: number): [number, number] => {
    for (let i = 1; i < n; i += 1) {
      if (d <= cumM[i] || i === n - 1) {
        const span = cumM[i] - cumM[i - 1];
        const k = span > 0 ? Math.max(0, Math.min(1, (d - cumM[i - 1]) / span)) : 0;
        const [a, b] = [poly.coords[i - 1], poly.coords[i]];
        return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      }
    }
    return poly.coords[n - 1];
  };
  /** Continues the end segment straight on by extraM of map distance. */
  const beyond = (atStart: boolean, extraM: number): [number, number] => {
    const [inner, outer] = atStart ? [1, 0] : [n - 2, n - 1];
    const [a, b] = [poly.coords[inner], poly.coords[outer]];
    const len = Math.hypot((b[0] - a[0]) * cosLat, b[1] - a[1]);
    if (len <= 0 || extraM <= 0) return b;
    const k = extraM / len;
    return [b[0] + (b[0] - a[0]) * k, b[1] + (b[1] - a[1]) * k];
  };

  const coords: [number, number][] = [];
  coords.push(fromM < 0 ? beyond(true, -fromM) : pointAtM(fromM));
  if (fromM < 0) coords.push(poly.coords[0]);
  for (let i = 1; i < n - 1; i += 1) {
    if (cumM[i] > fromM + 1e-9 && cumM[i] < toM - 1e-9) coords.push(poly.coords[i]);
  }
  if (toM > totalM) coords.push(poly.coords[n - 1]);
  coords.push(toM > totalM ? beyond(false, toM - totalM) : pointAtM(toM));
  return coords;
}

type VisibleCandidateAnchor = {
  poly: ProjectedPolyline;
  anchorDistPx: number;
  coord: [number, number];
  screen: ScreenPoint;
  visibleSpanPx: number;
};

/** Collects visible candidate anchor points along a road's polylines inside safeRect. */
function findVisibleAnchors(polylines: ProjectedPolyline[], safeRect: Rect): VisibleCandidateAnchor[] {
  const candidates: VisibleCandidateAnchor[] = [];
  for (const poly of polylines) {
    for (let i = 1; i < poly.coords.length; i += 1) {
      const sa = poly.screen[i - 1];
      const sb = poly.screen[i];
      const clipped = clipSegmentToRect(sa, sb, safeRect);
      if (!clipped) continue;
      const [t0, t1] = clipped;
      const segPx = poly.cumPx[i] - poly.cumPx[i - 1];
      const visibleSpanPx = segPx * (t1 - t0);
      if (visibleSpanPx < 4) continue;
      const midT = (t0 + t1) * 0.5;
      const anchorDistPx = poly.cumPx[i - 1] + segPx * midT;
      const a = poly.coords[i - 1];
      const b = poly.coords[i];
      candidates.push({
        poly,
        anchorDistPx,
        coord: [a[0] + (b[0] - a[0]) * midT, a[1] + (b[1] - a[1]) * midT],
        screen: { x: sa.x + (sb.x - sa.x) * midT, y: sa.y + (sb.y - sa.y) * midT },
        visibleSpanPx,
      });
    }
  }
  return candidates;
}

function closestPointOnVisibleAnchors(
  polylines: ProjectedPolyline[],
  targetScreen: ScreenPoint,
  safeRect: Rect,
): { candidate: VisibleCandidateAnchor; distPx: number } | null {
  let best: { candidate: VisibleCandidateAnchor; distPx: number } | null = null;
  for (const poly of polylines) {
    for (let i = 1; i < poly.coords.length; i += 1) {
      const sa = poly.screen[i - 1];
      const sb = poly.screen[i];
      const clipped = clipSegmentToRect(sa, sb, safeRect);
      if (!clipped) continue;
      const [t0, t1] = clipped;
      const dx = sb.x - sa.x;
      const dy = sb.y - sa.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1) continue;
      const rawT = ((targetScreen.x - sa.x) * dx + (targetScreen.y - sa.y) * dy) / lenSq;
      const clampedT = Math.max(t0, Math.min(t1, rawT));
      const sx = sa.x + dx * clampedT;
      const sy = sa.y + dy * clampedT;
      const distPx = Math.hypot(targetScreen.x - sx, targetScreen.y - sy);
      if (!best || distPx < best.distPx) {
        const segPx = poly.cumPx[i] - poly.cumPx[i - 1];
        const a = poly.coords[i - 1];
        const b = poly.coords[i];
        best = {
          distPx,
          candidate: {
            poly,
            anchorDistPx: poly.cumPx[i - 1] + segPx * clampedT,
            coord: [a[0] + (b[0] - a[0]) * clampedT, a[1] + (b[1] - a[1]) * clampedT],
            screen: { x: sx, y: sy },
            visibleSpanPx: segPx * (t1 - t0),
          },
        };
      }
    }
  }
  return best;
}

export type PlanStreetLabelsInput = {
  segments: RawRoadSegment[];
  viewportWidth: number;
  viewportHeight: number;
  zoom: number;
  project: (lngLat: [number, number]) => ScreenPoint;
  density: number;
  currentRoad: string | null;
  vehiclePoint: (Point & { bearing: number }) | null;
  activeRoute: Pick<CalculatedRoute, "geometry"> | null;
  previousAnchors: Map<string, LabelAnchor>;
};

export type PlanStreetLabelsResult = {
  features: Feature<LineString, {
    name: string;
    key: string;
    sortKey: number;
    roadClass: string;
    isJunction: boolean;
    isCurrentRoad: boolean;
  }>[];
  nextAnchors: Map<string, LabelAnchor>;
};

export function planStreetLabels(input: PlanStreetLabelsInput): PlanStreetLabelsResult {
  const {
    segments,
    viewportWidth,
    viewportHeight,
    zoom,
    project,
    density,
    currentRoad,
    vehiclePoint,
    activeRoute,
    previousAnchors,
  } = input;

  if (zoom < MIN_ROAD_LABEL_ZOOM || viewportWidth < 80 || viewportHeight < 80 || segments.length === 0) {
    return { features: [], nextAnchors: new Map() };
  }

  const preset = getDensityPreset(density);
  const safeRect = safeViewportRect(viewportWidth, viewportHeight);
  // A placed label may drift a little past the safe area before it moves, so one near the edge does not hop back and forth.
  const keepRect: Rect = { left: safeRect.left - KEEP_MARGIN_PX, top: safeRect.top - KEEP_MARGIN_PX, right: safeRect.right + KEEP_MARGIN_PX, bottom: safeRect.bottom + KEEP_MARGIN_PX };
  const outerRect: Rect = { left: -40, top: -40, right: viewportWidth + 40, bottom: viewportHeight + 40 };
  const viewCenter: ScreenPoint = { x: viewportWidth * 0.5, y: viewportHeight * (vehiclePoint ? 0.44 : 0.5) };

  // 1. Group raw segments by normalized street name, keeping only segments touching the viewport
  type RoadGroup = {
    key: string;
    name: string;
    refs: Set<string>;
    bestClass: string;
    bestClassRank: number;
    polylines: ProjectedPolyline[];
    rawLines: [number, number][][];
    isCurrentRoad: boolean;
  };

  const groups = new Map<string, RoadGroup>();

  for (const seg of segments) {
    const trimmedName = seg.name.trim();
    if (!trimmedName || seg.coordinates.length < 2) continue;
    const poly = projectPolyline(seg.coordinates, project);
    if (!poly) continue;

    // Quick reject if no segment intersects the slightly expanded viewport
    let touchesView = false;
    for (let i = 1; i < poly.screen.length; i += 1) {
      if (clipSegmentToRect(poly.screen[i - 1], poly.screen[i], outerRect)) {
        touchesView = true;
        break;
      }
    }
    if (!touchesView) continue;

    const key = normalizeStreetKey(trimmedName);
    const rank = roadClassRank(seg.roadClass);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        name: trimmedName,
        refs: new Set(),
        bestClass: seg.roadClass,
        bestClassRank: rank,
        polylines: [],
        rawLines: [],
        isCurrentRoad: false,
      };
      groups.set(key, group);
    }
    if (seg.ref) group.refs.add(seg.ref);
    if (rank < group.bestClassRank) {
      group.bestClassRank = rank;
      group.bestClass = seg.roadClass;
    }
    group.polylines.push(poly);
    group.rawLines.push(seg.coordinates);
  }

  if (groups.size === 0) return { features: [], nextAnchors: new Map() };

  // 2. Identify the travel corridor (current road + active route geometry)
  const corridorLines: [number, number][][] = [];
  if (activeRoute && activeRoute.geometry.coordinates.length >= 2) {
    corridorLines.push(activeRoute.geometry.coordinates);
  }

  for (const group of groups.values()) {
    if (currentRoad) {
      const matches = matchesRoadOfTravel(currentRoad, {
        roadName: group.name,
        roadCandidates: group.refs.size > 0 ? [...group.refs] : undefined,
      });
      if (matches) {
        group.isCurrentRoad = true;
        for (const line of group.rawLines) corridorLines.push(line);
      }
    }
  }

  // If no currentRoad text resolved yet but we have a vehicle fix, pick the closest road to the vehicle as corridor
  if (corridorLines.length === 0 && vehiclePoint) {
    const vehicleScreen = project([vehiclePoint.longitude, vehiclePoint.latitude]);
    let closestGroup: RoadGroup | null = null;
    let closestDist = 36;
    for (const group of groups.values()) {
      const hit = closestPointOnVisibleAnchors(group.polylines, vehicleScreen, outerRect);
      if (hit && hit.distPx < closestDist) {
        closestDist = hit.distPx;
        closestGroup = group;
      }
    }
    if (closestGroup) {
      closestGroup.isCurrentRoad = true;
      for (const line of closestGroup.rawLines) corridorLines.push(line);
    }
  }

  const refLat = vehiclePoint?.latitude ?? groups.values().next().value?.rawLines[0]?.[0]?.[1] ?? 52.5;
  const cosLat = Math.cos(refLat * Math.PI / 180);
  const corridorSegments = buildCorridorSegments(corridorLines);

  // 3. Score each unique street, detect junctions with travel corridor, and choose/keep its single anchor
  type ScoredRoad = {
    group: RoadGroup;
    anchor: VisibleCandidateAnchor;
    keptAnchor: LabelAnchor | null;
    isJunction: boolean;
    isJunctionAhead: boolean;
    tier: number;
    score: number;
    sortKey: number;
  };

  const scored: ScoredRoad[] = [];

  for (const group of groups.values()) {
    const visibleAnchors = findVisibleAnchors(group.polylines, safeRect);
    if (visibleAnchors.length === 0) continue;

    // Detect if this road meets the road being travelled / active route
    let junctionPoint: [number, number] | null = null;
    let isJunction = false;
    let isJunctionAhead = false;
    let junctionAlongMetres = 0;

    if (!group.isCurrentRoad && corridorSegments.length > 0) {
      const junction = findJunctionWithCorridor(group.rawLines, corridorSegments, cosLat);
      if (junction) {
        isJunction = true;
        junctionPoint = junction.point;
        if (vehiclePoint) {
          const jPt: Point = { latitude: junction.point[1], longitude: junction.point[0] };
          const totalM = distanceKm(vehiclePoint, jPt) * 1000;
          const relDeg = headingDifference(bearingBetween(vehiclePoint, jPt), vehiclePoint.bearing);
          junctionAlongMetres = totalM * Math.cos(relDeg * Math.PI / 180);
          isJunctionAhead = junctionAlongMetres >= -25;
        } else {
          isJunctionAhead = true;
        }
      }
    }

    // Tier classification & density eligibility
    const isMajor = group.bestClassRank <= 2; // motorway, trunk, primary
    const isSecondary = group.bestClassRank === 3;
    const isTertiary = group.bestClassRank === 4;

    let tier = 4;
    let eligible = false;

    if (group.isCurrentRoad) {
      tier = 0;
      eligible = true;
    } else if (isJunction && isJunctionAhead) {
      tier = 1;
      eligible = true;
    } else if (isJunction) {
      tier = 2;
      eligible = true;
    } else if (isMajor) {
      tier = 2;
      eligible = preset.allowMajor || corridorSegments.length === 0;
    } else if (isSecondary) {
      tier = 3;
      eligible = preset.allowSecondary || (corridorSegments.length === 0 && density >= 10);
    } else if (isTertiary) {
      tier = 3;
      eligible = preset.allowTertiary;
    } else {
      tier = 4;
      eligible = preset.allowLocal;
    }

    if (!eligible) continue;

    // Choose anchor with sticky hysteresis:
    // If previous anchor is STILL inside safeRect, keep it rock-steady;
    // if it moved off-view (outside safeRect), automatically reposition onto the best visible stretch!
    let chosenAnchor: VisibleCandidateAnchor | null = null;
    let keptAnchor: LabelAnchor | null = null;
    const prev = previousAnchors.get(group.key);
    if (prev) {
      const prevScreen = project([prev.lon, prev.lat]);
      if (insideRect(prevScreen, keepRect)) {
        const sticky = closestPointOnVisibleAnchors(group.polylines, prevScreen, keepRect);
        if (sticky && sticky.distPx <= 32) {
          chosenAnchor = sticky.candidate;
          // Remember the original spot, not the re-snapped one, so tiny snaps cannot add up to a drift.
          keptAnchor = prev;
        }
      }
    }

    if (!chosenAnchor) {
      if (isJunction && junctionPoint) {
        // Place junction street name right near where it meets the road being travelled (offset ~36px down its visible arm)
        const junctionScreen = project(junctionPoint);
        if (insideRect(junctionScreen, safeRect)) {
          const nearJ = closestPointOnVisibleAnchors(group.polylines, junctionScreen, safeRect);
          if (nearJ) {
            const poly = nearJ.candidate.poly;
            const atJ = nearJ.candidate.anchorDistPx;
            const offset = 36;
            const distFwd = Math.min(poly.totalPx, atJ + offset);
            const distBack = Math.max(0, atJ - offset);
            const ptFwd = interpolateAlongPolyline(poly, distFwd);
            const ptBack = interpolateAlongPolyline(poly, distBack);
            const fwdInside = insideRect(ptFwd.screen, safeRect) && Math.abs(distFwd - atJ) >= 12;
            const backInside = insideRect(ptBack.screen, safeRect) && Math.abs(distBack - atJ) >= 12;
            if (fwdInside && (!backInside || (poly.totalPx - atJ) >= atJ)) {
              chosenAnchor = { poly, anchorDistPx: distFwd, coord: ptFwd.coord, screen: ptFwd.screen, visibleSpanPx: poly.totalPx };
            } else if (backInside) {
              chosenAnchor = { poly, anchorDistPx: distBack, coord: ptBack.coord, screen: ptBack.screen, visibleSpanPx: poly.totalPx };
            } else {
              chosenAnchor = nearJ.candidate;
            }
          }
        }
      }

      if (!chosenAnchor) {
        // Pick the best interior visible anchor: prefer longer visible spans close to viewCenter (ahead of driver)
        let bestScore = -Infinity;
        for (const cand of visibleAnchors) {
          const distToCenter = Math.hypot(cand.screen.x - viewCenter.x, cand.screen.y - viewCenter.y);
          const normDist = distToCenter / Math.max(1, Math.hypot(viewportWidth, viewportHeight));
          const spanBonus = Math.min(1, cand.visibleSpanPx / 160) * 0.65;
          const candidateScore = spanBonus - normDist;
          if (candidateScore > bestScore) {
            bestScore = candidateScore;
            chosenAnchor = cand;
          }
        }
      }
    }

    if (!chosenAnchor) continue;

    const distToCenter = Math.hypot(chosenAnchor.screen.x - viewCenter.x, chosenAnchor.screen.y - viewCenter.y);
    const priorityScore = isJunction && isJunctionAhead
      ? Math.max(0, junctionAlongMetres)
      : distToCenter + group.bestClassRank * 25;

    const sortKey = tier * 100 + Math.min(95, Math.round(priorityScore / 15));

    scored.push({
      group,
      anchor: chosenAnchor,
      keptAnchor,
      isJunction,
      isJunctionAhead,
      tier,
      score: priorityScore,
      sortKey,
    });
  }

  // 4. Sort by tier (current road -> junctions ahead -> other junctions & major -> secondary/tertiary -> local)
  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.score !== b.score) return a.score - b.score;
    return a.group.key.localeCompare(b.group.key);
  });

  // 5. Greedily accept up to maxLabels while enforcing screen-space spacing (relaxed for travel junctions)
  const accepted: ScoredRoad[] = [];
  const nextAnchors = new Map<string, LabelAnchor>();

  for (const item of scored) {
    if (accepted.length >= preset.maxLabels) break;

    const requiredGap = item.tier <= 1 ? preset.junctionGapPx : preset.minScreenGapPx;
    const tooClose = accepted.some((other) => {
      const gap = Math.min(requiredGap, other.tier <= 1 && item.tier <= 1 ? preset.junctionGapPx : requiredGap);
      return Math.hypot(item.anchor.screen.x - other.anchor.screen.x, item.anchor.screen.y - other.anchor.screen.y) < gap;
    });
    if (tooClose) continue;

    accepted.push(item);
    nextAnchors.set(item.group.key, item.keptAnchor ?? { lon: item.anchor.coord[0], lat: item.anchor.coord[1] });
  }
  // A street that lost its slot this time (too close to another label) keeps its old spot, so when
  // it comes back it reappears where it was instead of jumping to a new place along the road.
  for (const item of scored) {
    if (nextAnchors.has(item.group.key)) continue;
    const prev = previousAnchors.get(item.group.key);
    if (prev) nextAnchors.set(item.group.key, prev);
  }

  const features: PlanStreetLabelsResult["features"] = accepted.map((item) => ({
    type: "Feature",
    properties: {
      name: item.group.name,
      key: item.group.key,
      sortKey: item.sortKey,
      roadClass: item.group.bestClass,
      isJunction: item.isJunction,
      isCurrentRoad: item.group.isCurrentRoad,
    },
    geometry: {
      type: "LineString",
      coordinates: sliceCenteredPolyline(item.anchor.poly, item.anchor.anchorDistPx, zoom),
    },
  }));

  return { features, nextAnchors };
}

export function ensureSmartRoadNameLayer(map: maplibregl.Map) {
  if (!map.isStyleLoaded()) return;
  if (!map.getSource(SMART_ROAD_NAME_SOURCE)) {
    map.addSource(SMART_ROAD_NAME_SOURCE, { type: "geojson", data: EMPTY_COLLECTION as never, buffer: LABEL_TILE_BUFFER_PX });
  }
  if (!map.getLayer(SMART_ROAD_NAME_LAYER)) {
    // Insert right before route-b so street names stay below route shields & place labels,
    // and right above all roads, traffic, active route, and safety overlays.
    const before = map.getLayer("route-b") ? "route-b" : undefined;
    map.addLayer({
      id: SMART_ROAD_NAME_LAYER,
      type: "symbol",
      source: SMART_ROAD_NAME_SOURCE,
      minzoom: 12.8,
      layout: {
        "symbol-placement": "line-center",
        "symbol-sort-key": ["get", "sortKey"],
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 13, 9.45, 15, 11.25, 17, 13.95, 19, 16.2],
        "text-pitch-alignment": "viewport",
        "text-rotation-alignment": "map",
        "text-max-angle": 35,
        "text-padding": 8,
        "text-allow-overlap": false,
        "text-ignore-placement": false,
        "text-optional": true,
      },
      paint: {
        "text-color": "#282622",
        "text-halo-color": "#fffdf7",
        "text-halo-width": 2.0,
      },
    }, before);
  }
  if (map.getLayer("road-name")) {
    map.setLayoutProperty("road-name", "visibility", "none");
  }
}

export function updateSmartRoadNames(
  map: maplibregl.Map,
  options: {
    density: number;
    currentRoad: string | null;
    vehiclePoint: (Point & { bearing: number }) | null;
    activeRoute: Pick<CalculatedRoute, "geometry"> | null;
    previousAnchors: Map<string, LabelAnchor>;
  },
): Map<string, LabelAnchor> {
  if (!map.isStyleLoaded()) return options.previousAnchors;
  ensureSmartRoadNameLayer(map);

  const source = map.getSource(SMART_ROAD_NAME_SOURCE) as maplibregl.GeoJSONSource | undefined;
  if (!source) return options.previousAnchors;

  const zoom = map.getZoom();
  if (zoom < MIN_ROAD_LABEL_ZOOM) {
    source.setData(EMPTY_COLLECTION as never);
    return new Map();
  }

  const preset = getDensityPreset(options.density);
  if (map.getLayer(SMART_ROAD_NAME_LAYER)) {
    map.setLayoutProperty(SMART_ROAD_NAME_LAYER, "text-padding", preset.textPadding);
  }

  const canvas = map.getCanvas();
  const rawFeatures = map.getSource("openmaptiles")
    ? map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation_name" })
    : [];

  const segments: RawRoadSegment[] = [];
  for (const feature of rawFeatures) {
    const props = feature.properties as Record<string, unknown> | null;
    const name = typeof props?.name_en === "string" && props.name_en.trim()
      ? props.name_en
      : typeof props?.name === "string" ? props.name : "";
    if (!name.trim()) continue;
    const roadClass = typeof props?.class === "string" ? props.class : "minor";
    const ref = typeof props?.ref === "string" ? props.ref : null;
    const geom = feature.geometry;
    if (geom.type === "LineString") {
      segments.push({ name, ref, roadClass, coordinates: geom.coordinates as [number, number][] });
    } else if (geom.type === "MultiLineString") {
      for (const line of geom.coordinates as [number, number][][]) {
        segments.push({ name, ref, roadClass, coordinates: line });
      }
    }
  }

  const result = planStreetLabels({
    segments,
    viewportWidth: canvas.clientWidth,
    viewportHeight: canvas.clientHeight,
    zoom,
    project: (lngLat) => map.project(lngLat),
    density: options.density,
    currentRoad: options.currentRoad,
    vehiclePoint: options.vehiclePoint,
    activeRoute: options.activeRoute,
    previousAnchors: options.previousAnchors,
  });

  source.setData({ type: "FeatureCollection", features: result.features } as never);
  return result.nextAnchors;
}
