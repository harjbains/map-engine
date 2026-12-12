import assert from "node:assert/strict";
import test from "node:test";
import { buildZoneLines, corridorQuery, polylineLengthMetres, type AverageSpeedPair, type ZoneRoadWay } from "../src/ported-map/lib/average-speed-zones.ts";
import { clipCoordsBetweenCameras } from "../src/ported-map/lib/safety.ts";

type LonLat = [number, number];
const M_LAT = 111_320;
const lonScale = (lat: number) => M_LAT * Math.cos((lat * Math.PI) / 180);

const origin = { latitude: 52.5, longitude: -2.0 };
/** Converts local metres (x east, y north) to [lon, lat]. */
const at = (x: number, y: number): LonLat => [origin.longitude + x / lonScale(origin.latitude), origin.latitude + y / M_LAT];
const pt = (x: number, y: number) => ({ longitude: at(x, y)[0], latitude: at(x, y)[1] });

function pair(a: { x: number; y: number }, b: { x: number; y: number }, extra: Partial<AverageSpeedPair> = {}): AverageSpeedPair {
  return {
    id: "test-zone",
    roadLabel: "A4123 Test Road",
    roadKeys: ["name:test road", "ref:A4123"],
    a: pt(a.x, a.y),
    b: pt(b.x, b.y),
    speed: "40",
    ...extra,
  };
}

let nextNode = 1;
function way(id: number, points: LonLat[], tags: Record<string, string>, nodeIds?: number[]): ZoneRoadWay {
  return { id, coords: points, tags, nodes: nodeIds ?? points.map(() => nextNode++) };
}

function distanceToLine(p: LonLat, line: LonLat[]) {
  let best = Infinity;
  for (let i = 1; i < line.length; i += 1) {
    const ls = lonScale(p[1]);
    const ax = (line[i - 1][0] - p[0]) * ls, ay = (line[i - 1][1] - p[1]) * M_LAT;
    const bx = (line[i][0] - p[0]) * ls, by = (line[i][1] - p[1]) * M_LAT;
    const sx = bx - ax, sy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * sx + ay * sy) / (sx * sx + sy * sy || 1)));
    best = Math.min(best, Math.hypot(ax + t * sx, ay + t * sy));
  }
  return best;
}

test("a strongly curved corridor is coloured end to end with no gaps", () => {
  // A 2 km road that bows 450 m away from the straight camera-to-camera line.
  const arc: LonLat[] = [];
  for (let i = 0; i <= 40; i += 1) {
    const x = (i / 40) * 2_000;
    arc.push(at(x, Math.sin((i / 40) * Math.PI) * 450));
  }
  const zone = pair({ x: 0, y: 0 }, { x: 2_000, y: 0 });
  const roads = [way(1, arc.slice(0, 15), { highway: "primary", ref: "A4123", name: "Test Road" }),
    way(2, arc.slice(14), { highway: "primary", ref: "A4123", name: "Test Road" })];
  roads[1].nodes![0] = roads[0].nodes![14]; // shared junction node

  const lines = buildZoneLines(zone, roads);
  assert.equal(lines.length, 1, "two-way single carriageway gives one line");
  const length = polylineLengthMetres(lines[0]);
  const fullArc = polylineLengthMetres(arc);
  assert.ok(Math.abs(length - fullArc) < 15, `covers the whole arc (${length.toFixed(0)} vs ${fullArc.toFixed(0)} m)`);

  // The old straight-line clipper rejects the bowed middle section.
  const oldMiddle = clipCoordsBetweenCameras(arc.slice(14, 27), zone.a, zone.b, 160);
  assert.equal(oldMiddle, null, "old method drops this section");
});

test("dual carriageways get a line on each side, following one-way direction", () => {
  const north = [at(0, 12), at(1_200, 12)];
  const south = [at(1_200, -12), at(0, -12)];
  const zone = pair({ x: 0, y: 0 }, { x: 1_200, y: 0 });
  const lines = buildZoneLines(zone, [
    way(1, north, { highway: "trunk", ref: "A4123", oneway: "yes" }),
    way(2, south, { highway: "trunk", ref: "A4123", oneway: "yes" }),
  ]);
  assert.equal(lines.length, 2);
  const ys = lines.map((line) => line[Math.floor(line.length / 2)][1]).sort();
  assert.ok(ys[0] < origin.latitude && ys[1] > origin.latitude, "one line per carriageway");
  for (const line of lines) assert.ok(polylineLengthMetres(line) > 1_150);
});

test("routes along the named road rather than a shorter unnamed side road", () => {
  const main = [at(0, 0), at(500, 250), at(1_000, 0)];
  const ratRun = [at(0, 0), at(1_000, 0)];
  const zone = pair({ x: 0, y: 0 }, { x: 1_000, y: 0 });
  const mainWay = way(1, main, { highway: "primary", name: "Test Road" });
  const sideWay = way(2, ratRun, { highway: "residential", name: "Back Lane" }, [mainWay.nodes![0], mainWay.nodes![2]]);
  const [line] = buildZoneLines(zone, [mainWay, sideWay]);
  assert.ok(distanceToLine(at(500, 250), line) < 3, "passes through the bend of the corridor road");
});

test("zone ends are trimmed to the camera positions", () => {
  const road = [at(-800, 0), at(2_000, 0)];
  const zone = pair({ x: 0, y: 5 }, { x: 1_000, y: -5 });
  const [line] = buildZoneLines(zone, [way(1, road, { highway: "primary", ref: "A4123" })]);
  const length = polylineLengthMetres(line);
  assert.ok(Math.abs(length - 1_000) < 3, `length ${length.toFixed(1)}`);
});

test("many short OSM ways chained by shared nodes join into one continuous zone", () => {
  const roads: ZoneRoadWay[] = [];
  let lastNode = nextNode++;
  for (let i = 0; i < 12; i += 1) {
    const end = nextNode++;
    roads.push(way(100 + i, [at(i * 150, Math.cos(i) * 30), at((i + 1) * 150, Math.cos(i + 1) * 30)], { highway: "secondary", name: i % 2 ? "Test Road" : "TEST ROAD" }, [lastNode, end]));
    lastNode = end;
  }
  const zone = pair({ x: 0, y: 30 }, { x: 1_800, y: Math.cos(12) * 30 });
  const lines = buildZoneLines(zone, roads);
  assert.equal(lines.length, 1);
  assert.ok(polylineLengthMetres(lines[0]) > 1_790);
});

test("no road near the cameras yields nothing rather than a wrong line", () => {
  const zone = pair({ x: 0, y: 0 }, { x: 1_000, y: 0 });
  const lines = buildZoneLines(zone, [way(1, [at(0, 2_000), at(1_000, 2_000)], { highway: "primary", ref: "A4123" })]);
  assert.equal(lines.length, 0);
});

test("corridor query asks for each zone's own area", () => {
  const query = corridorQuery([pair({ x: 0, y: 0 }, { x: 1_000, y: 0 }), pair({ x: 5_000, y: 0 }, { x: 6_000, y: 0 })]);
  assert.equal((query.match(/way\(/g) ?? []).length, 2);
  assert.match(query, /out body geom/);
});
