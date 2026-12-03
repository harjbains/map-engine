import assert from "node:assert/strict";
import test from "node:test";
import type maplibregl from "maplibre-gl";
import { DEFAULT_SETTINGS, MAP_INTERFACES, normalizeMapInterface, type MapInterface } from "../src/ported-map/map-engine/config.js";
import { applyMapTheme, getBrowserThemeColor, MAP_THEME_PAINTS, ROUTE_THEME_COLORS } from "../src/ported-map/map-engine/map-theme.js";

function createFakeMap(layerIds: string[]) {
  const layers = new Set(layerIds);
  const paint = new Map<string, Record<string, unknown>>();
  const layout = new Map<string, Record<string, unknown>>();
  const zoomRanges = new Map<string, [number, number]>();

  const fakeMap = {
    getLayer(id: string) {
      return layers.has(id) ? { id } : undefined;
    },
    setPaintProperty(id: string, prop: string, value: unknown) {
      const entry = paint.get(id) ?? {};
      entry[prop] = value;
      paint.set(id, entry);
    },
    setLayoutProperty(id: string, prop: string, value: unknown) {
      const entry = layout.get(id) ?? {};
      entry[prop] = value;
      layout.set(id, entry);
    },
    setLayerZoomRange(id: string, min: number, max: number) {
      zoomRanges.set(id, [min, max]);
    },
  };

  return {
    map: fakeMap as unknown as maplibregl.Map,
    paint,
    layout,
    zoomRanges,
  };
}

const ALL_THEMED_LAYERS = [
  "background",
  "residential",
  "vegetation",
  "park",
  "water",
  "waterway",
  "building-flat",
  "building-3d",
  "path",
  "road-motorway-casing",
  "road-motorway",
  "road-a-casing",
  "road-a",
  "road-b-casing",
  "road-b",
  "road-local-casing",
  "road-local",
  "road-name",
  "route-motorway",
  "route-a",
  "route-b",
  "place-city",
  "place-town",
  "place-village",
  "place-centre",
  "place-centre-sub",
  "active-route-casing",
  "active-route-line",
];

test("settings expose exactly 3 map interfaces defaulting to classic", () => {
  assert.deepEqual(
    MAP_INTERFACES.map((item) => item.id),
    ["classic", "google", "uber"],
  );
  assert.equal(DEFAULT_SETTINGS.mapInterface, "classic");
  assert.equal(normalizeMapInterface("google"), "google");
  assert.equal(normalizeMapInterface("uber"), "uber");
  assert.equal(normalizeMapInterface("classic"), "classic");
  assert.equal(normalizeMapInterface("unknown"), "classic");
  assert.equal(normalizeMapInterface(undefined), "classic");
});

test("all 3 map interfaces apply authentic day and night colour schemes, fonts, and route colours", () => {
  const { map, paint, layout } = createFakeMap(ALL_THEMED_LAYERS);

  // Classic day
  applyMapTheme(map, false, "classic");
  assert.equal(paint.get("background")?.["background-color"], "#f1efe8");
  assert.equal(paint.get("road-motorway")?.["line-color"], "#367dbf");
  assert.equal(paint.get("active-route-line")?.["line-color"], "#6844e4");
  assert.deepEqual(layout.get("place-city")?.["text-font"], ["Noto Sans Regular"]);
  assert.deepEqual(layout.get("road-name")?.["text-font"], ["Noto Sans Regular"]);

  // Google Maps day
  applyMapTheme(map, false, "google");
  assert.equal(paint.get("background")?.["background-color"], "#f1f3f4");
  assert.equal(paint.get("water")?.["fill-color"], "#9fd3f7");
  assert.equal(paint.get("road-motorway")?.["line-color"], "#f8c465");
  assert.equal(paint.get("road-a")?.["line-color"], "#fee293");
  assert.equal(paint.get("active-route-line")?.["line-color"], "#4285f4");
  assert.deepEqual(layout.get("place-city")?.["text-font"], ["Noto Sans Bold"]);
  assert.deepEqual(layout.get("road-name")?.["text-font"], ["Noto Sans Regular"]);

  // Google Maps night
  applyMapTheme(map, true, "google");
  assert.equal(paint.get("background")?.["background-color"], "#242f3e");
  assert.equal(paint.get("water")?.["fill-color"], "#17263c");
  assert.equal(paint.get("active-route-line")?.["line-color"], "#669df6");

  // Uber Mapping day
  applyMapTheme(map, false, "uber");
  assert.equal(paint.get("background")?.["background-color"], "#f3f3f3");
  assert.equal(paint.get("road-motorway")?.["line-color"], "#ced8e5");
  assert.equal(paint.get("active-route-line")?.["line-color"], "#276ef1");
  assert.deepEqual(layout.get("road-name")?.["text-font"], ["Noto Sans Bold"]);
  assert.deepEqual(layout.get("place-city")?.["text-font"], ["Noto Sans Bold"]);

  // Uber Mapping night
  applyMapTheme(map, true, "uber");
  assert.equal(paint.get("background")?.["background-color"], "#141414");
  assert.equal(paint.get("road-motorway")?.["line-color"], "#5c5c5c");
  assert.equal(paint.get("active-route-line")?.["line-color"], "#4c8bf5");
});

test("switching classic -> google -> uber -> classic restores classic properties cleanly", () => {
  const first = createFakeMap(ALL_THEMED_LAYERS);
  applyMapTheme(first.map, false, "classic");

  const cycled = createFakeMap(ALL_THEMED_LAYERS);
  const sequence: Array<[MapInterface, boolean]> = [
    ["classic", false],
    ["google", false],
    ["google", true],
    ["uber", false],
    ["uber", true],
    ["classic", true],
    ["classic", false],
  ];
  for (const [iface, dark] of sequence) {
    applyMapTheme(cycled.map, dark, iface);
  }

  assert.deepEqual(cycled.paint, first.paint);
  assert.deepEqual(cycled.layout, first.layout);
  assert.deepEqual(cycled.zoomRanges, first.zoomRanges);
});

test("every interface defines matching paint property sets and distinct browser theme colours", () => {
  const classicDayKeys = MAP_THEME_PAINTS.classic.day.map(([l, p]) => `${l}:${p}`).sort();
  for (const iface of ["classic", "google", "uber"] as const) {
    for (const mode of ["day", "night"] as const) {
      const keys = MAP_THEME_PAINTS[iface][mode].map(([l, p]) => `${l}:${p}`).sort();
      assert.deepEqual(keys, classicDayKeys, `${iface}.${mode} must define the exact same paint keys`);
      assert.ok(ROUTE_THEME_COLORS[iface][mode].line.startsWith("#"));
      assert.ok(ROUTE_THEME_COLORS[iface][mode].casing.startsWith("#"));
    }
  }
  assert.notEqual(getBrowserThemeColor(false, "classic"), getBrowserThemeColor(false, "google"));
  assert.notEqual(getBrowserThemeColor(true, "google"), getBrowserThemeColor(true, "uber"));
});

test("applyMapTheme mirrors road-name styles to road-name-smart and hides raw road-name", () => {
  const { map, paint, layout } = createFakeMap([...ALL_THEMED_LAYERS, "road-name-smart"]);
  applyMapTheme(map, false, "uber");
  assert.equal(layout.get("road-name")?.["visibility"], "none");
  assert.equal(paint.get("road-name-smart")?.["text-color"], "#141414");
  assert.deepEqual(layout.get("road-name-smart")?.["text-font"], ["Noto Sans Bold"]);

  applyMapTheme(map, true, "google");
  assert.equal(layout.get("road-name")?.["visibility"], "none");
  assert.equal(paint.get("road-name-smart")?.["text-color"], "#dadce0");
  assert.deepEqual(layout.get("road-name-smart")?.["text-font"], ["Noto Sans Regular"]);
});
