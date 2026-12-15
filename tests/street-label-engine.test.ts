import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SETTINGS, normalizeStreetNameDensity } from "../src/ported-map/map-engine/config.js";
import { getDensityPreset, planStreetLabels, streetNameDensityLabel, type LabelAnchor, type RawRoadSegment } from "../src/ported-map/map-engine/street-label-engine.js";

/** Simple linear local projection around Birmingham (52.48, -1.90) for deterministic geometry tests. */
function makeProjector(centerLon: number, centerLat: number, width = 800, height = 600, pxPerDegLat = 120_000) {
  const cosLat = Math.cos(centerLat * Math.PI / 180);
  const pxPerDegLon = pxPerDegLat * cosLat;
  return (lngLat: [number, number]) => ({
    x: width / 2 + (lngLat[0] - centerLon) * pxPerDegLon,
    y: height / 2 - (lngLat[1] - centerLat) * pxPerDegLat,
  });
}

test("streetNameDensity defaults to 55 and normalizes cleanly to 0..100 in steps of 5", () => {
  assert.equal(DEFAULT_SETTINGS.streetNameDensity, 55);
  assert.equal(normalizeStreetNameDensity(undefined), 55);
  assert.equal(normalizeStreetNameDensity(-10), 0);
  assert.equal(normalizeStreetNameDensity(142), 100);
  assert.equal(normalizeStreetNameDensity(33), 35);
  assert.equal(streetNameDensityLabel(10), "Junctions only");
  assert.equal(streetNameDensityLabel(30), "Minimal");
  assert.equal(streetNameDensityLabel(55), "Balanced");
  assert.equal(streetNameDensityLabel(75), "Detailed");
  assert.equal(streetNameDensityLabel(100), "All streets");
});

test("limits every street name to appear at most once in the viewport across split tile segments", () => {
  const centerLon = -1.90;
  const centerLat = 52.48;
  const project = makeProjector(centerLon, centerLat);

  // Hagley Road split into 5 consecutive vector-tile pieces across the viewport
  const segments: RawRoadSegment[] = [
    { name: "Hagley Road", ref: "A456", roadClass: "primary", coordinates: [[-1.904, 52.480], [-1.902, 52.480]] },
    { name: "Hagley Road", ref: "A456", roadClass: "primary", coordinates: [[-1.902, 52.480], [-1.900, 52.480]] },
    { name: "Hagley Road", ref: "A456", roadClass: "primary", coordinates: [[-1.900, 52.480], [-1.898, 52.480]] },
    { name: "Hagley Road", ref: "A456", roadClass: "primary", coordinates: [[-1.898, 52.480], [-1.896, 52.480]] },
    { name: "hagley road", ref: "A456", roadClass: "primary", coordinates: [[-1.896, 52.480], [-1.894, 52.480]] },
  ];

  const result = planStreetLabels({
    segments,
    viewportWidth: 800,
    viewportHeight: 600,
    zoom: 16,
    project,
    density: 100,
    currentRoad: "A456 Hagley Road",
    vehiclePoint: null,
    activeRoute: null,
    previousAnchors: new Map(),
  });

  const hagleyLabels = result.features.filter((f) => f.properties.key === "hagley road");
  assert.equal(hagleyLabels.length, 1);
  assert.equal(hagleyLabels[0].properties.name, "Hagley Road");
});

test("keeps a street label sticky while in view and repositions it when it moves off view", () => {
  const longRoad: RawRoadSegment[] = [
    { name: "Wolverhampton Road", ref: "A4123", roadClass: "primary", coordinates: [[-1.900, 52.475], [-1.900, 52.480], [-1.900, 52.485], [-1.900, 52.490]] },
  ];

  // Frame 1: centered at 52.480
  const frame1 = planStreetLabels({
    segments: longRoad,
    viewportWidth: 800,
    viewportHeight: 600,
    zoom: 16,
    project: makeProjector(-1.900, 52.480),
    density: 55,
    currentRoad: "Wolverhampton Road",
    vehiclePoint: null,
    activeRoute: null,
    previousAnchors: new Map(),
  });
  const anchor1 = frame1.nextAnchors.get("wolverhampton road");
  assert.ok(anchor1, "initial anchor should be placed");

  // Frame 2: small pan north (0.0005 deg) — anchor1 is still well inside view, so it should stay put
  const frame2 = planStreetLabels({
    segments: longRoad,
    viewportWidth: 800,
    viewportHeight: 600,
    zoom: 16,
    project: makeProjector(-1.900, 52.4805),
    density: 55,
    currentRoad: "Wolverhampton Road",
    vehiclePoint: null,
    activeRoute: null,
    previousAnchors: frame1.nextAnchors,
  });
  const anchor2 = frame2.nextAnchors.get("wolverhampton road");
  assert.ok(anchor2);
  assert.ok(Math.abs(anchor2.lat - anchor1.lat) < 0.00015, "label should remain sticky while still inside viewport");

  // Frame 3: large pan north to 52.486 — anchor1 (around 52.480) is now completely off the bottom of the screen!
  const projectFrame3 = makeProjector(-1.900, 52.486);
  const oldScreenPos = projectFrame3([anchor1.lon, anchor1.lat]);
  assert.ok(oldScreenPos.y > 600, "previous anchor should now be off-screen");

  const frame3 = planStreetLabels({
    segments: longRoad,
    viewportWidth: 800,
    viewportHeight: 600,
    zoom: 16,
    project: projectFrame3,
    density: 55,
    currentRoad: "Wolverhampton Road",
    vehiclePoint: null,
    activeRoute: null,
    previousAnchors: frame2.nextAnchors,
  });
  const anchor3 = frame3.nextAnchors.get("wolverhampton road");
  assert.ok(anchor3, "road still visible in viewport must receive a repositioned label");
  const newScreenPos = projectFrame3([anchor3.lon, anchor3.lat]);
  assert.ok(newScreenPos.y >= 60 && newScreenPos.y <= 540, `repositioned label must be inside viewport, got y=${newScreenPos.y}`);
  assert.ok(anchor3.lat > anchor1.lat + 0.003, "repositioned anchor should have moved north onto the visible stretch");
});

test("low density prioritizes junctions along the road being travelled while hiding unrelated side streets", () => {
  const centerLon = -1.900;
  const centerLat = 52.480;
  const project = makeProjector(centerLon, centerLat);

  const segments: RawRoadSegment[] = [
    // Current road running south -> north along lon -1.900
    { name: "Hagley Road", ref: "A456", roadClass: "primary", coordinates: [[-1.900, 52.478], [-1.900, 52.482]] },
    // Junction street meeting Hagley Road ahead of the driver at (-1.900, 52.4808)
    { name: "Lordswood Road", roadClass: "residential", coordinates: [[-1.900, 52.4808], [-1.8975, 52.4808]] },
    // Unrelated residential side street 280m east, NOT touching Hagley Road
    { name: "Oak Close", roadClass: "residential", coordinates: [[-1.8958, 52.4792], [-1.8942, 52.4792]] },
  ];

  const vehiclePoint = { longitude: -1.900, latitude: 52.4795, bearing: 0 };

  // Low density (10% = Junctions only): keeps current road + junction street, hides unrelated Oak Close
  const minimal = planStreetLabels({
    segments,
    viewportWidth: 800,
    viewportHeight: 600,
    zoom: 16,
    project,
    density: 10,
    currentRoad: "A456 Hagley Road",
    vehiclePoint,
    activeRoute: null,
    previousAnchors: new Map<string, LabelAnchor>(),
  });

  const minimalNames = new Set(minimal.features.map((f) => f.properties.name));
  assert.ok(minimalNames.has("Hagley Road"), "current road must remain visible");
  assert.ok(minimalNames.has("Lordswood Road"), "junction street along current road must remain visible");
  assert.ok(!minimalNames.has("Oak Close"), "unrelated side street should be hidden at low density");

  const lordswood = minimal.features.find((f) => f.properties.name === "Lordswood Road");
  assert.equal(lordswood?.properties.isJunction, true);

  // High density (85% = Detailed): includes Oak Close too, with lower priority than the junction
  const detailed = planStreetLabels({
    segments,
    viewportWidth: 800,
    viewportHeight: 600,
    zoom: 16,
    project,
    density: 85,
    currentRoad: "A456 Hagley Road",
    vehiclePoint,
    activeRoute: null,
    previousAnchors: new Map<string, LabelAnchor>(),
  });

  const detailedNames = new Set(detailed.features.map((f) => f.properties.name));
  assert.ok(detailedNames.has("Oak Close"), "background residential street should appear at higher density");
  const lordswoodDetailed = detailed.features.find((f) => f.properties.name === "Lordswood Road")!;
  const oakDetailed = detailed.features.find((f) => f.properties.name === "Oak Close")!;
  assert.ok(lordswoodDetailed.properties.sortKey < oakDetailed.properties.sortKey, "junction street must outrank background street");
  assert.ok(getDensityPreset(10).textPadding > getDensityPreset(90).textPadding);
});

import { planStreetLabels as planForWalkTest } from "../src/ported-map/map-engine/street-label-engine.ts";

test("street labels stay put when zoom wobbles or tile pieces change (no walking)", () => {
  const road: [number, number][] = [];
  for (let i = 0; i <= 200; i += 1) road.push([-2.1 + i * 0.0002, 52.55 + Math.sin(i / 12) * 0.0008]);
  const pieces = [road.slice(0, 90), road.slice(89)];
  const midpoints: number[] = [];
  let previous = new Map();
  for (let step = 0; step < 30; step += 1) {
    const zoom = 15 + Math.sin(step / 5) * 0.15;
    const scale = 256 * 2 ** zoom / 360;
    const cx = -2.085 + step * 0.00005;
    const project = ([lon, lat]: [number, number]) => ({ x: 400 + (lon - cx) * scale, y: 400 - (lat - 52.552) * scale * 1.64 });
    const segments = (step % 2 ? [road] : pieces).map((coordinates) => ({ name: "Test Road", roadClass: "secondary", coordinates }));
    const result = planForWalkTest({ segments, viewportWidth: 800, viewportHeight: 800, zoom, project, density: 60, currentRoad: null, vehiclePoint: null, activeRoute: null, previousAnchors: previous });
    previous = result.nextAnchors;
    const line = result.features[0].geometry.coordinates as [number, number][];
    const lengths = line.slice(1).map((point, i) => Math.hypot(point[0] - line[i][0], (point[1] - line[i][1]) * 1.64));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    let walked = 0;
    for (let i = 0; i < lengths.length; i += 1) {
      if (walked + lengths[i] >= total / 2) { midpoints.push(line[i][0] + (line[i + 1][0] - line[i][0]) * ((total / 2 - walked) / lengths[i])); break; }
      walked += lengths[i];
    }
  }
  const spread = Math.max(...midpoints) - Math.min(...midpoints);
  assert.ok(spread < 0.00005, `label centre moved ${(spread * 69000).toFixed(1)} m`);
});

test("street labels stay put on a tilted (3D) map as the car moves", () => {
  const road: [number, number][] = [];
  for (let i = 0; i <= 200; i += 1) road.push([-2.1 + i * 0.0002, 52.55 + i * 0.00012]);
  const midpoints: number[] = [];
  let previous = new Map();
  for (let step = 0; step < 30; step += 1) {
    const zoom = 15;
    const scale = 256 * 2 ** zoom / 360;
    const cx = -2.085 + step * 0.00004;
    // Crude perspective: ground further up the screen is squeezed, as with a pitched camera.
    const project = ([lon, lat]: [number, number]) => {
      const gx = (lon - cx) * scale;
      const gy = (lat - 52.552) * scale * 1.64;
      const depth = 1 + Math.max(-0.6, gy / 900);
      return { x: 400 + gx / depth, y: 520 - gy / depth };
    };
    const segments = [{ name: "Test Road", roadClass: "secondary", coordinates: road }];
    const result = planForWalkTest({ segments, viewportWidth: 800, viewportHeight: 800, zoom, project, density: 60, currentRoad: null, vehiclePoint: null, activeRoute: null, previousAnchors: previous });
    previous = result.nextAnchors;
    const line = result.features[0].geometry.coordinates as [number, number][];
    const lengths = line.slice(1).map((point, i) => Math.hypot(point[0] - line[i][0], (point[1] - line[i][1]) * 1.64));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    let walked = 0;
    for (let i = 0; i < lengths.length; i += 1) {
      if (walked + lengths[i] >= total / 2) { midpoints.push(line[i][0] + (line[i + 1][0] - line[i][0]) * ((total / 2 - walked) / lengths[i])); break; }
      walked += lengths[i];
    }
  }
  const spread = Math.max(...midpoints) - Math.min(...midpoints);
  assert.ok(spread < 0.00005, `label centre moved ${(spread * 69000).toFixed(1)} m`);
});
