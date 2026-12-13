/**
 * Average speed zone geometry, built by routing along the real road network.
 *
 * Why this exists: the previous approach clipped whatever road happened to be loaded
 * against the straight line between the two cameras. Bends, long corridors that ran
 * outside the 2.4 km safety fetch, unnamed tile fragments and partial overlay refreshes
 * all left gaps. Here each corridor is fetched on its own, turned into a small road graph
 * and routed camera-to-camera (once per direction so both carriageways are covered).
 * Results are cached for a long time and drawn from their own map source.
 */
import { fetchOverpass, KNOWN_WEST_MIDLANDS_AVG_SPEED_PAIRS, type SafetyFeatureCollection } from "./safety";
import { BUNDLED_ZONE_GEOMETRY } from "../data/average-speed-zone-geometry";

export type AverageSpeedPair = (typeof KNOWN_WEST_MIDLANDS_AVG_SPEED_PAIRS)[number];
type LonLat = [number, number];

export type ZoneRoadWay = {
  id: number;
  /** OSM node ids, parallel to coords. Optional: coordinates are used as keys when missing. */
  nodes?: number[];
  coords: LonLat[];
  tags: Record<string, string>;
};

const DRIVABLE_RE = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|road)(_link)?$/;
const DENSIFY_METRES = 20;
const CACHE_KEY = "map-engine-avg-speed-zones-v1";
const CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;
const FAILED_RETRY_MS = 6 * 60 * 60 * 1_000;
const CORRIDOR_PADDING_METRES = 300;
const BATCH_SIZE = 6;

// ---------- small geometry helpers (local equirectangular metres) ----------

const M_PER_DEG_LAT = 111_320;
const lonScaleAt = (lat: number) => M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);

function metresBetween(a: LonLat, b: LonLat) {
  const ls = lonScaleAt((a[1] + b[1]) / 2);
  return Math.hypot((b[0] - a[0]) * ls, (b[1] - a[1]) * M_PER_DEG_LAT);
}

/** Projects p onto segment a-b. Returns the closest point, its distance and fraction along. */
function projectOnSegment(p: LonLat, a: LonLat, b: LonLat) {
  const ls = lonScaleAt(p[1]);
  const ax = (a[0] - p[0]) * ls, ay = (a[1] - p[1]) * M_PER_DEG_LAT;
  const bx = (b[0] - p[0]) * ls, by = (b[1] - p[1]) * M_PER_DEG_LAT;
  const sx = bx - ax, sy = by - ay;
  const lenSq = sx * sx + sy * sy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, -(ax * sx + ay * sy) / lenSq));
  const point: LonLat = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return { point, distance: Math.hypot(ax + t * sx, ay + t * sy), t };
}

export function polylineLengthMetres(coords: LonLat[]) {
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) total += metresBetween(coords[i - 1], coords[i]);
  return total;
}

function toLonLat(point: { latitude: number; longitude: number }): LonLat {
  return [point.longitude, point.latitude];
}

// ---------- road matching ----------

function wayRoadKeys(tags: Record<string, string>) {
  const keys: string[] = [];
  for (const field of [tags.ref, tags.official_ref]) {
    if (!field) continue;
    for (const part of field.split(/[;/,]+/)) {
      const cleaned = part.replace(/\s+/g, "").toUpperCase();
      if (cleaned) keys.push(`ref:${cleaned}`);
    }
  }
  for (const field of [tags.name, tags["name:en"], tags.alt_name, tags.old_name]) {
    if (field) keys.push(`name:${field.trim().toLowerCase()}`);
  }
  return keys;
}

function normaliseKey(key: string) {
  return key.startsWith("ref:") ? `ref:${key.slice(4).replace(/\s+/g, "").toUpperCase()}` : key.trim().toLowerCase();
}

function wayMatchesPair(tags: Record<string, string>, pair: AverageSpeedPair) {
  const keys = new Set(wayRoadKeys(tags));
  return pair.roadKeys.some((key) => keys.has(normaliseKey(key)));
}

/** Cost multiplier per metre: strongly prefer the named/numbered corridor road. */
function edgeWeight(tags: Record<string, string>, matches: boolean) {
  let weight = matches ? 1 : 6;
  const highway = tags.highway ?? "";
  if (/_link$/.test(highway)) weight *= 2.5;
  if (/^(residential|living_street|unclassified|road)$/.test(highway)) weight *= 3;
  if (tags.junction === "roundabout" || tags.junction === "circular") weight *= matches ? 1.2 : 1.6;
  return weight;
}

function onewayDirection(tags: Record<string, string>): 0 | 1 | -1 {
  const value = (tags.oneway ?? "").toLowerCase();
  if (value === "yes" || value === "1" || value === "true") return 1;
  if (value === "-1" || value === "reverse") return -1;
  if (value === "no") return 0;
  if (tags.junction === "roundabout" || tags.junction === "circular") return 1;
  if (/^motorway$/.test(tags.highway ?? "")) return 1;
  return 0;
}

// ---------- graph ----------

type Graph = {
  coords: LonLat[];
  matches: boolean[]; // vertex lies on a corridor-matching way
  adjacency: Array<Array<{ to: number; cost: number }>>;
};

function buildGraph(ways: ZoneRoadWay[], pair: AverageSpeedPair, respectOneway: boolean): Graph {
  const coords: LonLat[] = [];
  const matches: boolean[] = [];
  const adjacency: Graph["adjacency"] = [];
  const index = new Map<string, number>();

  const vertex = (key: string, coord: LonLat, onMatch: boolean) => {
    let id = index.get(key);
    if (id === undefined) {
      id = coords.length;
      index.set(key, id);
      coords.push(coord);
      matches.push(onMatch);
      adjacency.push([]);
    } else if (onMatch) {
      matches[id] = true;
    }
    return id;
  };

  for (const way of ways) {
    if (!DRIVABLE_RE.test(way.tags.highway ?? "") || way.coords.length < 2) continue;
    if (/^(no|private)$/.test(way.tags.access ?? "") && !/^(yes|designated|destination)$/.test(way.tags.motor_vehicle ?? way.tags.motorcar ?? "")) continue;
    const isMatch = wayMatchesPair(way.tags, pair);
    const weight = edgeWeight(way.tags, isMatch);
    const oneway = respectOneway ? onewayDirection(way.tags) : 0;
    const keyFor = (i: number) => (way.nodes?.[i] !== undefined ? `n${way.nodes[i]}` : `c${way.coords[i][0].toFixed(7)},${way.coords[i][1].toFixed(7)}`);

    let previous = vertex(keyFor(0), way.coords[0], isMatch);
    for (let i = 1; i < way.coords.length; i += 1) {
      const a = way.coords[i - 1];
      const b = way.coords[i];
      const length = metresBetween(a, b);
      const steps = Math.max(1, Math.ceil(length / DENSIFY_METRES));
      for (let s = 1; s <= steps; s += 1) {
        const current = s === steps
          ? vertex(keyFor(i), b, isMatch)
          : vertex(`w${way.id}:${i}:${s}`, [a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps], isMatch);
        const cost = (length / steps) * weight;
        if (oneway >= 0) adjacency[previous].push({ to: current, cost });
        if (oneway <= 0) adjacency[current].push({ to: previous, cost });
        previous = current;
      }
    }
  }
  return { coords, matches, adjacency };
}

/** Vertices near a camera, preferring the corridor road. Each carries an entry penalty. */
function anchorCandidates(graph: Graph, at: LonLat) {
  const found: Array<{ id: number; penalty: number }> = [];
  for (const radius of [45, 90, 180, 300]) {
    for (let id = 0; id < graph.coords.length; id += 1) {
      const distance = metresBetween(at, graph.coords[id]);
      if (distance > radius) continue;
      if (!graph.matches[id] && distance > 40) continue;
      found.push({ id, penalty: distance * (graph.matches[id] ? 3 : 12) });
    }
    if (found.some((candidate) => graph.matches[candidate.id])) break;
  }
  return found;
}

class MinHeap {
  private items: Array<[number, number]> = [];
  get size() { return this.items.length; }
  push(cost: number, id: number) {
    const items = this.items;
    items.push([cost, id]);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent][0] <= items[i][0]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }
  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop()!;
    if (items.length) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let smallest = i;
        if (l < items.length && items[l][0] < items[smallest][0]) smallest = l;
        if (r < items.length && items[r][0] < items[smallest][0]) smallest = r;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}

function shortestPath(graph: Graph, from: LonLat, to: LonLat): LonLat[] | null {
  const sources = anchorCandidates(graph, from);
  const targets = new Map(anchorCandidates(graph, to).map((c) => [c.id, c.penalty]));
  if (!sources.length || !targets.size) return null;

  const best = new Float64Array(graph.coords.length).fill(Infinity);
  const previous = new Int32Array(graph.coords.length).fill(-1);
  const heap = new MinHeap();
  for (const source of sources) {
    if (source.penalty < best[source.id]) {
      best[source.id] = source.penalty;
      heap.push(source.penalty, source.id);
    }
  }
  let bestTotal = Infinity;
  let bestTarget = -1;
  while (heap.size) {
    const [cost, id] = heap.pop();
    if (cost > best[id]) continue;
    if (cost >= bestTotal) break;
    const terminal = targets.get(id);
    if (terminal !== undefined && cost + terminal < bestTotal) {
      bestTotal = cost + terminal;
      bestTarget = id;
    }
    for (const edge of graph.adjacency[id]) {
      const next = cost + edge.cost;
      if (next < best[edge.to]) {
        best[edge.to] = next;
        previous[edge.to] = id;
        heap.push(next, edge.to);
      }
    }
  }
  if (bestTarget < 0) return null;
  const path: LonLat[] = [];
  for (let id = bestTarget; id >= 0; id = previous[id]) path.push(graph.coords[id]);
  return path.reverse();
}

/** Trims a path so it starts at the projection of `start` and ends at the projection of `end`. */
export function trimPathToCameras(path: LonLat[], start: LonLat, end: LonLat): LonLat[] {
  if (path.length < 2) return path;
  const nearest = (p: LonLat) => {
    let bestIndex = 0;
    let bestHit = projectOnSegment(p, path[0], path[1]);
    for (let i = 1; i < path.length - 1; i += 1) {
      const hit = projectOnSegment(p, path[i], path[i + 1]);
      if (hit.distance < bestHit.distance) { bestHit = hit; bestIndex = i; }
    }
    return { index: bestIndex, point: bestHit.point, t: bestHit.t };
  };
  const s = nearest(start);
  const e = nearest(end);
  const sPos = s.index + s.t;
  const ePos = e.index + e.t;
  if (ePos <= sPos) return path;
  const trimmed: LonLat[] = [s.point];
  for (let i = s.index + 1; i <= e.index; i += 1) trimmed.push(path[i]);
  trimmed.push(e.point);
  return trimmed.filter((point, i) => i === 0 || metresBetween(point, trimmed[i - 1]) > 0.5);
}

function meanDistanceToPath(points: LonLat[], path: LonLat[]) {
  if (!points.length || path.length < 2) return Infinity;
  const step = Math.max(1, Math.floor(points.length / 25));
  let total = 0, count = 0;
  for (let i = 0; i < points.length; i += step) {
    let min = Infinity;
    for (let j = 1; j < path.length; j += 1) min = Math.min(min, projectOnSegment(points[i], path[j - 1], path[j]).distance);
    total += min;
    count += 1;
  }
  return total / count;
}

/** Drops redundant vertices left over from densifying (keeps shape within ~1.5 m). */
function simplify(coords: LonLat[], tolerance = 1.5): LonLat[] {
  if (coords.length <= 2) return coords;
  const keep = new Uint8Array(coords.length);
  keep[0] = keep[coords.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, coords.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let maxDistance = 0, index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const d = projectOnSegment(coords[i], coords[first], coords[last]).distance;
      if (d > maxDistance) { maxDistance = d; index = i; }
    }
    if (index >= 0 && maxDistance > tolerance) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return coords.filter((_, i) => keep[i]);
}

/**
 * Builds the coloured line(s) for one zone: A→B and B→A along the road network.
 * Dual carriageways give two lines; a two-way single carriageway gives one.
 */
export function buildZoneLines(pair: AverageSpeedPair, ways: ZoneRoadWay[]): LonLat[][] {
  const a = toLonLat(pair.a);
  const b = toLonLat(pair.b);
  const straight = metresBetween(a, b);
  const maxLength = straight * 2.2 + 400;

  const route = (graph: Graph, from: LonLat, to: LonLat) => {
    const raw = shortestPath(graph, from, to);
    if (!raw || raw.length < 2) return null;
    const trimmed = trimPathToCameras(raw, from, to);
    const length = polylineLengthMetres(trimmed);
    if (length < 40 || length > maxLength) return null;
    return simplify(trimmed);
  };

  const directed = buildGraph(ways, pair, true);
  let forward = route(directed, a, b);
  let backward = route(directed, b, a);
  if (!forward && !backward) {
    const undirected = buildGraph(ways, pair, false);
    forward = route(undirected, a, b);
  }

  const lines: LonLat[][] = [];
  if (forward) lines.push(forward);
  if (backward) {
    const sameRoad = forward && meanDistanceToPath(backward, forward) < 9;
    if (!sameRoad) lines.push([...backward].reverse());
  }
  return lines;
}

export function zoneFeatures(pair: AverageSpeedPair, lines: LonLat[][]): SafetyFeatureCollection["features"] {
  const speedLimit = Number(pair.speed);
  return lines.map((coordinates, index) => ({
    type: "Feature" as const,
    id: `avg-zone/${pair.id}/${index}`,
    properties: {
      kind: "average_speed_zone" as const,
      label: `AVG ${pair.speed} MPH`,
      roadName: pair.roadLabel,
      speedLimit: Number.isFinite(speedLimit) ? speedLimit : undefined,
      zoneId: pair.id,
    },
    geometry: { type: "LineString" as const, coordinates },
  }));
}

// ---------- fetching + caching ----------

type CacheShape = {
  signature: string;
  zones: Record<string, { savedAt: number; lines: LonLat[][] }>;
  failed: Record<string, number>;
};

function pairSignature(pair: AverageSpeedPair) {
  return `${pair.id}|${pair.a.latitude},${pair.a.longitude}|${pair.b.latitude},${pair.b.longitude}|${pair.speed}|${pair.roadKeys.join(",")}`;
}

function readCache(): CacheShape {
  const empty: CacheShape = { signature: "1", zones: {}, failed: {} };
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as CacheShape;
    return parsed?.zones ? { ...empty, ...parsed } : empty;
  } catch {
    return empty;
  }
}

function writeCache(cache: CacheShape) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { /* storage full or unavailable */ }
}

function corridorBbox(pair: AverageSpeedPair) {
  const pad = CORRIDOR_PADDING_METRES;
  const midLat = (pair.a.latitude + pair.b.latitude) / 2;
  const dLat = pad / M_PER_DEG_LAT;
  const dLon = pad / lonScaleAt(midLat);
  const minLat = Math.min(pair.a.latitude, pair.b.latitude) - dLat;
  const maxLat = Math.max(pair.a.latitude, pair.b.latitude) + dLat;
  const minLon = Math.min(pair.a.longitude, pair.b.longitude) - dLon;
  const maxLon = Math.max(pair.a.longitude, pair.b.longitude) + dLon;
  return { minLat, maxLat, minLon, maxLon };
}

export function corridorQuery(pairs: AverageSpeedPair[]) {
  const parts = pairs.map((pair) => {
    const box = corridorBbox(pair);
    return `way(${box.minLat.toFixed(5)},${box.minLon.toFixed(5)},${box.maxLat.toFixed(5)},${box.maxLon.toFixed(5)})["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|road)(_link)?$"];`;
  });
  return `[out:json][timeout:25];(${parts.join("")});out body geom qt;`;
}

type OverpassWay = { type: string; id: number; nodes?: number[]; geometry?: Array<{ lat: number; lon: number }>; tags?: Record<string, string> };

export function overpassToRoadWays(elements: OverpassWay[]): ZoneRoadWay[] {
  const ways: ZoneRoadWay[] = [];
  for (const element of elements) {
    if (element.type !== "way" || !element.geometry || element.geometry.length < 2) continue;
    const coords = element.geometry.map(({ lon, lat }) => [lon, lat] as LonLat);
    const nodes = element.nodes && element.nodes.length === coords.length ? element.nodes : undefined;
    ways.push({ id: element.id, nodes, coords, tags: element.tags ?? {} });
  }
  return ways;
}

function waysInCorridor(ways: ZoneRoadWay[], pair: AverageSpeedPair) {
  const box = corridorBbox(pair);
  return ways.filter((way) => way.coords.some(([lon, lat]) => lat >= box.minLat && lat <= box.maxLat && lon >= box.minLon && lon <= box.maxLon));
}

/**
 * Pre-built road lines shipped with the app. Used only while the pair's camera points still match
 * the ones the line was built from, so editing a zone automatically falls back to live building.
 */
export function bundledZoneLines(pair: AverageSpeedPair): LonLat[][] | null {
  const bundled = BUNDLED_ZONE_GEOMETRY[pair.id];
  if (!bundled?.lines.length) return null;
  const same = (p: { latitude: number; longitude: number }, q: [number, number]) => metresBetween(toLonLat(p), q) < 3;
  return same(pair.a, bundled.a) && same(pair.b, bundled.b) ? bundled.lines : null;
}

export type AverageSpeedZoneStatus = { resolved: Set<string>; pending: Set<string>; failed: Set<string> };

/**
 * Emits bundled and cached zones immediately, then fetches and routes any zones that have no
 * bundled line and are missing or stale in the cache.
 * `onUpdate` receives the full collection each time it grows.
 */
export async function loadAverageSpeedZones(
  onUpdate: (data: SafetyFeatureCollection, status: AverageSpeedZoneStatus) => void,
  pairs: AverageSpeedPair[] = KNOWN_WEST_MIDLANDS_AVG_SPEED_PAIRS,
  signal?: AbortSignal,
) {
  const cache = readCache();
  const now = Date.now();
  const resolved = new Map<string, LonLat[][]>();
  const failed = new Set<string>();
  const toFetch: AverageSpeedPair[] = [];

  for (const pair of pairs) {
    const bundled = bundledZoneLines(pair);
    if (bundled) {
      resolved.set(pair.id, bundled);
      continue;
    }
    const signature = pairSignature(pair);
    const entry = cache.zones[signature];
    if (entry && entry.lines.length && now - entry.savedAt < CACHE_MAX_AGE_MS) {
      resolved.set(pair.id, entry.lines);
    } else if (cache.failed[signature] && now - cache.failed[signature] < FAILED_RETRY_MS) {
      failed.add(pair.id);
      if (entry?.lines.length) resolved.set(pair.id, entry.lines);
    } else {
      if (entry?.lines.length) resolved.set(pair.id, entry.lines); // show stale while refreshing
      toFetch.push(pair);
    }
  }

  const emit = () => {
    const features = pairs.flatMap((pair) => (resolved.has(pair.id) ? zoneFeatures(pair, resolved.get(pair.id)!) : []));
    const pending = new Set(toFetch.map((pair) => pair.id).filter((id) => !resolved.has(id) && !failed.has(id)));
    onUpdate({ type: "FeatureCollection", features }, { resolved: new Set(resolved.keys()), pending, failed });
  };
  emit();

  for (let i = 0; i < toFetch.length; i += BATCH_SIZE) {
    if (signal?.aborted) return;
    const batch = toFetch.slice(i, i + BATCH_SIZE);
    let ways: ZoneRoadWay[];
    try {
      const payload = await fetchOverpass(corridorQuery(batch), 0, 2_500, signal, 40_000);
      ways = overpassToRoadWays((payload.elements ?? []) as OverpassWay[]);
    } catch {
      continue; // network trouble: leave these pending, try again next load
    }
    for (const pair of batch) {
      const signature = pairSignature(pair);
      const lines = buildZoneLines(pair, waysInCorridor(ways, pair));
      if (lines.length) {
        resolved.set(pair.id, lines);
        cache.zones[signature] = { savedAt: Date.now(), lines };
        delete cache.failed[signature];
        failed.delete(pair.id);
      } else {
        cache.failed[signature] = Date.now();
        failed.add(pair.id);
      }
    }
    // Forget entries for zones that were edited or removed from the list.
    const live = new Set(pairs.map(pairSignature));
    for (const key of Object.keys(cache.zones)) if (!live.has(key)) delete cache.zones[key];
    writeCache(cache);
    emit();
  }
}
