import type maplibregl from "maplibre-gl";
import type { MapInterface } from "./config";
import { SMART_ROAD_NAME_LAYER } from "./street-label-engine.ts";

export const ROAD_WIDTH_SCALE = 0.528;
export const B_ROAD_WIDTH_SCALE = 0.528;
export const MOTORWAY_WIDTH_SCALE = 0.528;
export const LOCAL_ROAD_WIDTH_SCALE = 0.528;

export const ROAD_HIERARCHY_MIN_ZOOM = [
  ["road-motorway", 4],
  ["road-a", 4],
  ["road-b", 8],
] as const;
export const ROUTE_SHIELD_MIN_ZOOM = [
  ["route-motorway", 4],
  ["route-a", 6],
  ["route-b", 10],
] as const;
export const LOCAL_ROAD_MIN_ZOOM = 12;
const LOCAL_ROAD_OPACITY = ["interpolate", ["linear"], ["zoom"], 12, 0.52, 14, 0.9, 16, 0.98];
const LOCAL_ROAD_CASING_OPACITY = ["interpolate", ["linear"], ["zoom"], 12, 0.4, 14, 0.85, 16, 0.98];

export const PLACE_LAYERS = ["place-city", "place-town", "place-village"] as const;
export const PLACE_MIN_ZOOM = [
  ["place-city", 4],
  ["place-town", 8],
  ["place-village", 12],
] as const;
export const PLACE_LAYOUTS = [
  ["place-city", ["interpolate", ["linear"], ["zoom"], 4, 12, 8, 15, 12, 18, 15, 21]],
  ["place-town", ["interpolate", ["linear"], ["zoom"], 8, 10, 11, 12, 14, 14.5, 16, 16.5]],
  ["place-village", ["interpolate", ["linear"], ["zoom"], 12, 9, 14, 11, 16, 12.5]],
] as const;

const BASE_CASING_WIDTH = ["interpolate", ["exponential", 1.3], ["zoom"], 5, 3, 8, 5.5, 10, 8.5, 12, 12, 14, 19, 17, 34, 19, 48];
const BASE_ROAD_WIDTH = ["interpolate", ["exponential", 1.3], ["zoom"], 5, 1.8, 8, 3.5, 10, 6, 12, 9, 14, 15, 17, 28, 19, 40];

const scaleRoadWidthOutput = (value: unknown, scale: number): unknown => {
  if (typeof value === "number") return Number((value * scale).toFixed(3));
  if (Array.isArray(value) && value[0] === "case") {
    return ["case", value[1], scaleRoadWidthOutput(value[2], scale), scaleRoadWidthOutput(value[3], scale)];
  }
  return value;
};

const scaleRoadWidth = (width: unknown[], scale = LOCAL_ROAD_WIDTH_SCALE) =>
  width.map((value, index) => (index >= 4 && index % 2 === 0 ? scaleRoadWidthOutput(value, scale) : value));

const UNIFORM_CASING_WIDTH = scaleRoadWidth(BASE_CASING_WIDTH, LOCAL_ROAD_WIDTH_SCALE);
const UNIFORM_ROAD_WIDTH = scaleRoadWidth(BASE_ROAD_WIDTH, LOCAL_ROAD_WIDTH_SCALE);
const MOTORWAY_CASING_WIDTH = UNIFORM_CASING_WIDTH;
const MOTORWAY_WIDTH = UNIFORM_ROAD_WIDTH;
const A_ROAD_CASING_WIDTH = UNIFORM_CASING_WIDTH;
const A_ROAD_WIDTH = UNIFORM_ROAD_WIDTH;
const B_ROAD_CASING_WIDTH = UNIFORM_CASING_WIDTH;
const B_ROAD_WIDTH = UNIFORM_ROAD_WIDTH;
const LOCAL_ROAD_CASING_WIDTH = UNIFORM_CASING_WIDTH;
const LOCAL_ROAD_WIDTH = UNIFORM_ROAD_WIDTH;

const GOOGLE_MOTORWAY_CASING_WIDTH = scaleRoadWidth(BASE_CASING_WIDTH, 0.63);
const GOOGLE_MOTORWAY_WIDTH = scaleRoadWidth(BASE_ROAD_WIDTH, 0.63);
const GOOGLE_A_CASING_WIDTH = scaleRoadWidth(BASE_CASING_WIDTH, 0.57);
const GOOGLE_A_WIDTH = scaleRoadWidth(BASE_ROAD_WIDTH, 0.57);
const GOOGLE_B_CASING_WIDTH = scaleRoadWidth(BASE_CASING_WIDTH, 0.52);
const GOOGLE_B_WIDTH = scaleRoadWidth(BASE_ROAD_WIDTH, 0.52);
const GOOGLE_LOCAL_CASING_WIDTH = scaleRoadWidth(BASE_CASING_WIDTH, 0.46);
const GOOGLE_LOCAL_WIDTH = scaleRoadWidth(BASE_ROAD_WIDTH, 0.46);

const UBER_MOTORWAY_CASING_WIDTH = scaleRoadWidth(BASE_CASING_WIDTH, 0.65);
const UBER_MOTORWAY_WIDTH = scaleRoadWidth(BASE_ROAD_WIDTH, 0.65);
const UBER_A_CASING_WIDTH = scaleRoadWidth(BASE_CASING_WIDTH, 0.59);
const UBER_A_WIDTH = scaleRoadWidth(BASE_ROAD_WIDTH, 0.59);
const UBER_B_CASING_WIDTH = scaleRoadWidth(BASE_CASING_WIDTH, 0.54);
const UBER_B_WIDTH = scaleRoadWidth(BASE_ROAD_WIDTH, 0.54);
const UBER_LOCAL_CASING_WIDTH = scaleRoadWidth(BASE_CASING_WIDTH, 0.49);
const UBER_LOCAL_WIDTH = scaleRoadWidth(BASE_ROAD_WIDTH, 0.49);

const SERVICE_ROAD = ["==", ["get", "class"], "service"];

const NIGHT_LOCAL_FILL = [
  "match", ["get", "class"],
  "tertiary", "#687278",
  ["residential", "unclassified", "living_street"], "#50595e",
  "minor", "#454e53",
  "service", "#343b3f",
  "#454e53",
];
const NIGHT_LOCAL_CASING = [
  "match", ["get", "class"],
  "tertiary", "#252c30",
  ["residential", "unclassified", "living_street"], "#20272a",
  ["minor", "service"], "#1b2124",
  "#20272a",
];

const GOOGLE_DAY_LOCAL_CASING = [
  "match", ["get", "class"],
  "tertiary", "#cfd4dc",
  ["residential", "unclassified", "living_street"], "#d6dadf",
  ["minor", "service"], "#dde0e4",
  "#d6dadf",
];
const GOOGLE_NIGHT_LOCAL_FILL = [
  "match", ["get", "class"],
  "tertiary", "#424f60",
  ["residential", "unclassified", "living_street"], "#384454",
  "minor", "#323d4c",
  "service", "#2c3745",
  "#384454",
];
const GOOGLE_NIGHT_LOCAL_CASING = [
  "match", ["get", "class"],
  "tertiary", "#232e3c",
  ["residential", "unclassified", "living_street"], "#202a37",
  ["minor", "service"], "#1d2632",
  "#202a37",
];

const UBER_DAY_LOCAL_CASING = [
  "match", ["get", "class"],
  "tertiary", "#cfd4db",
  ["residential", "unclassified", "living_street"], "#d8dce1",
  ["minor", "service"], "#e0e3e7",
  "#d8dce1",
];
const UBER_NIGHT_LOCAL_FILL = [
  "match", ["get", "class"],
  "tertiary", "#323232",
  ["residential", "unclassified", "living_street"], "#2a2a2a",
  "minor", "#242424",
  "service", "#1f1f1f",
  "#2a2a2a",
];
const UBER_NIGHT_LOCAL_CASING = [
  "match", ["get", "class"],
  "tertiary", "#191919",
  ["residential", "unclassified", "living_street"], "#171717",
  ["minor", "service"], "#151515",
  "#171717",
];

type PaintTuple = [string, string, unknown];
type ThemeMode = "day" | "night";

export const ROUTE_THEME_COLORS: Record<MapInterface, Record<ThemeMode, { casing: string; line: string }>> = {
  classic: {
    day: { casing: "#f7f4ff", line: "#6844e4" },
    night: { casing: "#f7f4ff", line: "#6844e4" },
  },
  google: {
    day: { casing: "#185abc", line: "#4285f4" },
    night: { casing: "#174ea6", line: "#669df6" },
  },
  uber: {
    day: { casing: "#174291", line: "#276ef1" },
    night: { casing: "#1d4ed8", line: "#4c8bf5" },
  },
};

export function getBrowserThemeColor(darkMode: boolean, mapInterface: MapInterface = "classic"): string {
  const mode: ThemeMode = darkMode ? "night" : "day";
  if (mapInterface === "google") return mode === "night" ? "#202124" : "#f1f3f4";
  if (mapInterface === "uber") return mode === "night" ? "#141414" : "#f3f3f3";
  return mode === "night" ? "#0b0f11" : "#e8e6de";
}

const CLASSIC_PAINTS: Record<ThemeMode, PaintTuple[]> = {
  day: [
    ["background", "background-color", "#f1efe8"],
    ["residential", "fill-color", "#ece8df"],
    ["vegetation", "fill-color", "#dce8ce"],
    ["park", "fill-color", "#d7e6c5"],
    ["water", "fill-color", "#bddfec"],
    ["waterway", "line-color", "#72b4cf"],
    ["building-flat", "fill-color", "#d9d2c8"],
    ["building-flat", "fill-outline-color", "#aaa195"],
    ["building-flat", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 13, 0.12, 15, 0.34, 18, 0.45]],
    ["building-3d", "fill-extrusion-color", "#cbc5bc"],
    ["building-3d", "fill-extrusion-opacity", ["interpolate", ["linear"], ["zoom"], 14, 0.16, 17, 0.34]],
    ["path", "line-color", "#aa8174"],
    ["road-motorway-casing", "line-color", "#183f62"],
    ["road-motorway-casing", "line-width", MOTORWAY_CASING_WIDTH],
    ["road-motorway", "line-color", "#367dbf"],
    ["road-motorway", "line-width", MOTORWAY_WIDTH],
    ["road-a-casing", "line-color", "#28573a"],
    ["road-a-casing", "line-width", A_ROAD_CASING_WIDTH],
    ["road-a", "line-color", "#3f7f54"],
    ["road-a", "line-width", A_ROAD_WIDTH],
    ["road-b-casing", "line-color", "#667a84"],
    ["road-b-casing", "line-width", B_ROAD_CASING_WIDTH],
    ["road-b", "line-color", "#9fb3be"],
    ["road-b", "line-width", B_ROAD_WIDTH],
    ["road-local-casing", "line-color", ["match", ["get", "class"], "tertiary", "#89867f", ["residential", "unclassified", "living_street"], "#9b978f", "minor", "#aaa69e", "service", "#b9b6af", "#9b978f"]],
    ["road-local-casing", "line-width", LOCAL_ROAD_CASING_WIDTH],
    ["road-local", "line-color", ["case", SERVICE_ROAD, "#deded7", "#fffdf7"]],
    ["road-local", "line-width", LOCAL_ROAD_WIDTH],
    ["road-local", "line-opacity", LOCAL_ROAD_OPACITY],
    ["road-local-casing", "line-opacity", LOCAL_ROAD_CASING_OPACITY],
    ["road-name", "text-color", "#282622"],
    ["road-name", "text-halo-color", "#fffdf7"],
    ["road-name", "text-halo-width", 2.0],
    ["route-motorway", "text-color", "#fff"],
    ["route-motorway", "text-halo-color", "#245d91"],
    ["route-motorway", "text-halo-width", 5.5],
    ["route-a", "text-color", "#ffffff"],
    ["route-a", "text-halo-color", "#28573a"],
    ["route-a", "text-halo-width", 7],
    ["route-b", "text-color", "#182126"],
    ["route-b", "text-halo-color", "#9fb3be"],
    ["route-b", "text-halo-width", 7],
    ["place-city", "text-color", "#2c302e"],
    ["place-city", "text-halo-color", "#f1efe8"],
    ["place-city", "text-halo-width", 2.0],
    ["place-town", "text-color", "#2c302e"],
    ["place-town", "text-halo-color", "#f1efe8"],
    ["place-town", "text-halo-width", 1.7],
    ["place-village", "text-color", "#2c302e"],
    ["place-village", "text-halo-color", "#f1efe8"],
    ["place-village", "text-halo-width", 1.4],
    ["place-centre", "text-color", "#772f2f"],
    ["place-centre", "text-halo-color", "#f1efe8"],
    ["place-centre", "text-halo-width", 2.6],
    ["place-centre-sub", "text-color", "#772f2f"],
    ["place-centre-sub", "text-halo-color", "#f1efe8"],
    ["place-centre-sub", "text-halo-width", 2.0],
  ],
  night: [
    ["background", "background-color", "#0b0f11"],
    ["residential", "fill-color", "#11171a"],
    ["vegetation", "fill-color", "#111d17"],
    ["park", "fill-color", "#17251d"],
    ["water", "fill-color", "#143247"],
    ["waterway", "line-color", "#285b74"],
    ["building-flat", "fill-color", "#20272b"],
    ["building-flat", "fill-outline-color", "#2a3439"],
    ["building-flat", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 13, 0.1, 16, 0.3, 18, 0.38]],
    ["building-3d", "fill-extrusion-color", "#263036"],
    ["building-3d", "fill-extrusion-opacity", ["interpolate", ["linear"], ["zoom"], 14, 0.12, 17, 0.28]],
    ["path", "line-color", "#303a3f"],
    ["road-motorway-casing", "line-color", "#0e2b43"],
    ["road-motorway-casing", "line-width", MOTORWAY_CASING_WIDTH],
    ["road-motorway", "line-color", "#347fc2"],
    ["road-motorway", "line-width", MOTORWAY_WIDTH],
    ["road-a-casing", "line-color", "#1a3d29"],
    ["road-a-casing", "line-width", A_ROAD_CASING_WIDTH],
    ["road-a", "line-color", "#4f9a68"],
    ["road-a", "line-width", A_ROAD_WIDTH],
    ["road-b-casing", "line-color", "#303b42"],
    ["road-b-casing", "line-width", B_ROAD_CASING_WIDTH],
    ["road-b", "line-color", "#718792"],
    ["road-b", "line-width", B_ROAD_WIDTH],
    ["road-local-casing", "line-color", NIGHT_LOCAL_CASING],
    ["road-local-casing", "line-width", LOCAL_ROAD_CASING_WIDTH],
    ["road-local", "line-color", NIGHT_LOCAL_FILL],
    ["road-local", "line-width", LOCAL_ROAD_WIDTH],
    ["road-local", "line-opacity", LOCAL_ROAD_OPACITY],
    ["road-local-casing", "line-opacity", LOCAL_ROAD_CASING_OPACITY],
    ["road-name", "text-color", "#e2e7e9"],
    ["road-name", "text-halo-color", "#171d20"],
    ["road-name", "text-halo-width", 2.1],
    ["route-motorway", "text-color", "#f7fbff"],
    ["route-motorway", "text-halo-color", "#225e92"],
    ["route-motorway", "text-halo-width", 5.5],
    ["route-a", "text-color", "#ffffff"],
    ["route-a", "text-halo-color", "#28573a"],
    ["route-a", "text-halo-width", 7],
    ["route-b", "text-color", "#ffffff"],
    ["route-b", "text-halo-color", "#526873"],
    ["route-b", "text-halo-width", 7],
    ["place-city", "text-color", "#b9c8ce"],
    ["place-city", "text-halo-color", "#0b0f11"],
    ["place-city", "text-halo-width", 2.0],
    ["place-town", "text-color", "#b9c8ce"],
    ["place-town", "text-halo-color", "#0b0f11"],
    ["place-town", "text-halo-width", 1.7],
    ["place-village", "text-color", "#b9c8ce"],
    ["place-village", "text-halo-color", "#0b0f11"],
    ["place-village", "text-halo-width", 1.4],
    ["place-centre", "text-color", "#e6b0a8"],
    ["place-centre", "text-halo-color", "#0b0f11"],
    ["place-centre", "text-halo-width", 2.6],
    ["place-centre-sub", "text-color", "#e6b0a8"],
    ["place-centre-sub", "text-halo-color", "#0b0f11"],
    ["place-centre-sub", "text-halo-width", 2.0],
  ],
};

const GOOGLE_PAINTS: Record<ThemeMode, PaintTuple[]> = {
  day: [
    ["background", "background-color", "#f1f3f4"],
    ["residential", "fill-color", "#eceff1"],
    ["vegetation", "fill-color", "#d4eed1"],
    ["park", "fill-color", "#c3e8c3"],
    ["water", "fill-color", "#9fd3f7"],
    ["waterway", "line-color", "#8ac7f2"],
    ["building-flat", "fill-color", "#e3e6ea"],
    ["building-flat", "fill-outline-color", "#cfd4da"],
    ["building-flat", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 13, 0.25, 15, 0.62, 18, 0.84]],
    ["building-3d", "fill-extrusion-color", "#dde1e6"],
    ["building-3d", "fill-extrusion-opacity", ["interpolate", ["linear"], ["zoom"], 14, 0.22, 17, 0.44]],
    ["path", "line-color", "#d5cfc4"],
    ["road-motorway-casing", "line-color", "#e09d38"],
    ["road-motorway-casing", "line-width", GOOGLE_MOTORWAY_CASING_WIDTH],
    ["road-motorway", "line-color", "#f8c465"],
    ["road-motorway", "line-width", GOOGLE_MOTORWAY_WIDTH],
    ["road-a-casing", "line-color", "#e2be60"],
    ["road-a-casing", "line-width", GOOGLE_A_CASING_WIDTH],
    ["road-a", "line-color", "#fee293"],
    ["road-a", "line-width", GOOGLE_A_WIDTH],
    ["road-b-casing", "line-color", "#cfd4dc"],
    ["road-b-casing", "line-width", GOOGLE_B_CASING_WIDTH],
    ["road-b", "line-color", "#ffffff"],
    ["road-b", "line-width", GOOGLE_B_WIDTH],
    ["road-local-casing", "line-color", GOOGLE_DAY_LOCAL_CASING],
    ["road-local-casing", "line-width", GOOGLE_LOCAL_CASING_WIDTH],
    ["road-local", "line-color", ["case", SERVICE_ROAD, "#f5f6f7", "#ffffff"]],
    ["road-local", "line-width", GOOGLE_LOCAL_WIDTH],
    ["road-local", "line-opacity", LOCAL_ROAD_OPACITY],
    ["road-local-casing", "line-opacity", LOCAL_ROAD_CASING_OPACITY],
    ["road-name", "text-color", "#3c4043"],
    ["road-name", "text-halo-color", "#ffffff"],
    ["road-name", "text-halo-width", 1.6],
    ["route-motorway", "text-color", "#ffffff"],
    ["route-motorway", "text-halo-color", "#1a73e8"],
    ["route-motorway", "text-halo-width", 5.8],
    ["route-a", "text-color", "#ffffff"],
    ["route-a", "text-halo-color", "#1e8e3e"],
    ["route-a", "text-halo-width", 5.6],
    ["route-b", "text-color", "#3c4043"],
    ["route-b", "text-halo-color", "#e8eaed"],
    ["route-b", "text-halo-width", 5.2],
    ["place-city", "text-color", "#202124"],
    ["place-city", "text-halo-color", "#ffffff"],
    ["place-city", "text-halo-width", 1.8],
    ["place-town", "text-color", "#3c4043"],
    ["place-town", "text-halo-color", "#ffffff"],
    ["place-town", "text-halo-width", 1.6],
    ["place-village", "text-color", "#5f6368"],
    ["place-village", "text-halo-color", "#ffffff"],
    ["place-village", "text-halo-width", 1.4],
    ["place-centre", "text-color", "#1a73e8"],
    ["place-centre", "text-halo-color", "#ffffff"],
    ["place-centre", "text-halo-width", 2.0],
    ["place-centre-sub", "text-color", "#1967d2"],
    ["place-centre-sub", "text-halo-color", "#ffffff"],
    ["place-centre-sub", "text-halo-width", 1.8],
  ],
  night: [
    ["background", "background-color", "#242f3e"],
    ["residential", "fill-color", "#283444"],
    ["vegetation", "fill-color", "#263c3f"],
    ["park", "fill-color", "#294240"],
    ["water", "fill-color", "#17263c"],
    ["waterway", "line-color", "#1d324e"],
    ["building-flat", "fill-color", "#2d3a4b"],
    ["building-flat", "fill-outline-color", "#37465b"],
    ["building-flat", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 13, 0.22, 16, 0.52, 18, 0.68]],
    ["building-3d", "fill-extrusion-color", "#313f52"],
    ["building-3d", "fill-extrusion-opacity", ["interpolate", ["linear"], ["zoom"], 14, 0.18, 17, 0.36]],
    ["path", "line-color", "#3c4858"],
    ["road-motorway-casing", "line-color", "#8c5c36"],
    ["road-motorway-casing", "line-width", GOOGLE_MOTORWAY_CASING_WIDTH],
    ["road-motorway", "line-color", "#d59563"],
    ["road-motorway", "line-width", GOOGLE_MOTORWAY_WIDTH],
    ["road-a-casing", "line-color", "#52493b"],
    ["road-a-casing", "line-width", GOOGLE_A_CASING_WIDTH],
    ["road-a", "line-color", "#8e7b56"],
    ["road-a", "line-width", GOOGLE_A_WIDTH],
    ["road-b-casing", "line-color", "#293545"],
    ["road-b-casing", "line-width", GOOGLE_B_CASING_WIDTH],
    ["road-b", "line-color", "#4b596b"],
    ["road-b", "line-width", GOOGLE_B_WIDTH],
    ["road-local-casing", "line-color", GOOGLE_NIGHT_LOCAL_CASING],
    ["road-local-casing", "line-width", GOOGLE_LOCAL_CASING_WIDTH],
    ["road-local", "line-color", GOOGLE_NIGHT_LOCAL_FILL],
    ["road-local", "line-width", GOOGLE_LOCAL_WIDTH],
    ["road-local", "line-opacity", LOCAL_ROAD_OPACITY],
    ["road-local-casing", "line-opacity", LOCAL_ROAD_CASING_OPACITY],
    ["road-name", "text-color", "#dadce0"],
    ["road-name", "text-halo-color", "#242f3e"],
    ["road-name", "text-halo-width", 1.8],
    ["route-motorway", "text-color", "#ffffff"],
    ["route-motorway", "text-halo-color", "#1a73e8"],
    ["route-motorway", "text-halo-width", 5.8],
    ["route-a", "text-color", "#ffffff"],
    ["route-a", "text-halo-color", "#188038"],
    ["route-a", "text-halo-width", 5.6],
    ["route-b", "text-color", "#e8eaed"],
    ["route-b", "text-halo-color", "#3c4043"],
    ["route-b", "text-halo-width", 5.2],
    ["place-city", "text-color", "#e8eaed"],
    ["place-city", "text-halo-color", "#242f3e"],
    ["place-city", "text-halo-width", 1.8],
    ["place-town", "text-color", "#cbd0d6"],
    ["place-town", "text-halo-color", "#242f3e"],
    ["place-town", "text-halo-width", 1.6],
    ["place-village", "text-color", "#9aa0a6"],
    ["place-village", "text-halo-color", "#242f3e"],
    ["place-village", "text-halo-width", 1.4],
    ["place-centre", "text-color", "#8ab4f8"],
    ["place-centre", "text-halo-color", "#242f3e"],
    ["place-centre", "text-halo-width", 2.0],
    ["place-centre-sub", "text-color", "#8ab4f8"],
    ["place-centre-sub", "text-halo-color", "#242f3e"],
    ["place-centre-sub", "text-halo-width", 1.8],
  ],
};

const UBER_PAINTS: Record<ThemeMode, PaintTuple[]> = {
  day: [
    ["background", "background-color", "#f3f3f3"],
    ["residential", "fill-color", "#ebecee"],
    ["vegetation", "fill-color", "#dcecd6"],
    ["park", "fill-color", "#cfe6c8"],
    ["water", "fill-color", "#c1dcf0"],
    ["waterway", "line-color", "#a7cbe6"],
    ["building-flat", "fill-color", "#e2e4e7"],
    ["building-flat", "fill-outline-color", "#d1d4d9"],
    ["building-flat", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 13, 0.22, 15, 0.58, 18, 0.8]],
    ["building-3d", "fill-extrusion-color", "#dadde2"],
    ["building-3d", "fill-extrusion-opacity", ["interpolate", ["linear"], ["zoom"], 14, 0.2, 17, 0.42]],
    ["path", "line-color", "#d2d5da"],
    ["road-motorway-casing", "line-color", "#9aa8ba"],
    ["road-motorway-casing", "line-width", UBER_MOTORWAY_CASING_WIDTH],
    ["road-motorway", "line-color", "#ced8e5"],
    ["road-motorway", "line-width", UBER_MOTORWAY_WIDTH],
    ["road-a-casing", "line-color", "#b8c0ca"],
    ["road-a-casing", "line-width", UBER_A_CASING_WIDTH],
    ["road-a", "line-color", "#e6eaef"],
    ["road-a", "line-width", UBER_A_WIDTH],
    ["road-b-casing", "line-color", "#cbd1d8"],
    ["road-b-casing", "line-width", UBER_B_CASING_WIDTH],
    ["road-b", "line-color", "#f8f9fa"],
    ["road-b", "line-width", UBER_B_WIDTH],
    ["road-local-casing", "line-color", UBER_DAY_LOCAL_CASING],
    ["road-local-casing", "line-width", UBER_LOCAL_CASING_WIDTH],
    ["road-local", "line-color", ["case", SERVICE_ROAD, "#f5f6f7", "#ffffff"]],
    ["road-local", "line-width", UBER_LOCAL_WIDTH],
    ["road-local", "line-opacity", LOCAL_ROAD_OPACITY],
    ["road-local-casing", "line-opacity", LOCAL_ROAD_CASING_OPACITY],
    ["road-name", "text-color", "#141414"],
    ["road-name", "text-halo-color", "#ffffff"],
    ["road-name", "text-halo-width", 2.2],
    ["route-motorway", "text-color", "#ffffff"],
    ["route-motorway", "text-halo-color", "#276ef1"],
    ["route-motorway", "text-halo-width", 6.2],
    ["route-a", "text-color", "#ffffff"],
    ["route-a", "text-halo-color", "#1b1b1b"],
    ["route-a", "text-halo-width", 6.0],
    ["route-b", "text-color", "#ffffff"],
    ["route-b", "text-halo-color", "#545454"],
    ["route-b", "text-halo-width", 5.8],
    ["place-city", "text-color", "#141414"],
    ["place-city", "text-halo-color", "#f3f3f3"],
    ["place-city", "text-halo-width", 2.2],
    ["place-town", "text-color", "#2b2b2b"],
    ["place-town", "text-halo-color", "#f3f3f3"],
    ["place-town", "text-halo-width", 1.9],
    ["place-village", "text-color", "#545454"],
    ["place-village", "text-halo-color", "#f3f3f3"],
    ["place-village", "text-halo-width", 1.6],
    ["place-centre", "text-color", "#141414"],
    ["place-centre", "text-halo-color", "#ffffff"],
    ["place-centre", "text-halo-width", 2.4],
    ["place-centre-sub", "text-color", "#333333"],
    ["place-centre-sub", "text-halo-color", "#ffffff"],
    ["place-centre-sub", "text-halo-width", 2.0],
  ],
  night: [
    ["background", "background-color", "#141414"],
    ["residential", "fill-color", "#1a1a1a"],
    ["vegetation", "fill-color", "#17211b"],
    ["park", "fill-color", "#1b2820"],
    ["water", "fill-color", "#0e1b2b"],
    ["waterway", "line-color", "#15283e"],
    ["building-flat", "fill-color", "#222222"],
    ["building-flat", "fill-outline-color", "#2e2e2e"],
    ["building-flat", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 13, 0.18, 16, 0.45, 18, 0.62]],
    ["building-3d", "fill-extrusion-color", "#262626"],
    ["building-3d", "fill-extrusion-opacity", ["interpolate", ["linear"], ["zoom"], 14, 0.16, 17, 0.34]],
    ["path", "line-color", "#2a2a2a"],
    ["road-motorway-casing", "line-color", "#292929"],
    ["road-motorway-casing", "line-width", UBER_MOTORWAY_CASING_WIDTH],
    ["road-motorway", "line-color", "#5c5c5c"],
    ["road-motorway", "line-width", UBER_MOTORWAY_WIDTH],
    ["road-a-casing", "line-color", "#222222"],
    ["road-a-casing", "line-width", UBER_A_CASING_WIDTH],
    ["road-a", "line-color", "#474747"],
    ["road-a", "line-width", UBER_A_WIDTH],
    ["road-b-casing", "line-color", "#1d1d1d"],
    ["road-b-casing", "line-width", UBER_B_CASING_WIDTH],
    ["road-b", "line-color", "#383838"],
    ["road-b", "line-width", UBER_B_WIDTH],
    ["road-local-casing", "line-color", UBER_NIGHT_LOCAL_CASING],
    ["road-local-casing", "line-width", UBER_LOCAL_CASING_WIDTH],
    ["road-local", "line-color", UBER_NIGHT_LOCAL_FILL],
    ["road-local", "line-width", UBER_LOCAL_WIDTH],
    ["road-local", "line-opacity", LOCAL_ROAD_OPACITY],
    ["road-local-casing", "line-opacity", LOCAL_ROAD_CASING_OPACITY],
    ["road-name", "text-color", "#f2f2f2"],
    ["road-name", "text-halo-color", "#141414"],
    ["road-name", "text-halo-width", 2.3],
    ["route-motorway", "text-color", "#ffffff"],
    ["route-motorway", "text-halo-color", "#276ef1"],
    ["route-motorway", "text-halo-width", 6.2],
    ["route-a", "text-color", "#ffffff"],
    ["route-a", "text-halo-color", "#333333"],
    ["route-a", "text-halo-width", 6.0],
    ["route-b", "text-color", "#e5e5e5"],
    ["route-b", "text-halo-color", "#292929"],
    ["route-b", "text-halo-width", 5.8],
    ["place-city", "text-color", "#ffffff"],
    ["place-city", "text-halo-color", "#141414"],
    ["place-city", "text-halo-width", 2.2],
    ["place-town", "text-color", "#d4d4d4"],
    ["place-town", "text-halo-color", "#141414"],
    ["place-town", "text-halo-width", 1.9],
    ["place-village", "text-color", "#a6a6a6"],
    ["place-village", "text-halo-color", "#141414"],
    ["place-village", "text-halo-width", 1.6],
    ["place-centre", "text-color", "#ffffff"],
    ["place-centre", "text-halo-color", "#141414"],
    ["place-centre", "text-halo-width", 2.4],
    ["place-centre-sub", "text-color", "#d4d4d4"],
    ["place-centre-sub", "text-halo-color", "#141414"],
    ["place-centre-sub", "text-halo-width", 2.0],
  ],
};

export const MAP_THEME_PAINTS: Record<MapInterface, Record<ThemeMode, PaintTuple[]>> = {
  classic: CLASSIC_PAINTS,
  google: GOOGLE_PAINTS,
  uber: UBER_PAINTS,
};

type InterfaceTypography = {
  roadName: { font: string[]; spacing: number; letterSpacing: number; size: unknown[] };
  places: Record<(typeof PLACE_LAYERS)[number], { font: string[]; letterSpacing: number; size: unknown[] }>;
  placeCentres: { font: string[]; letterSpacing: number; subLetterSpacing: number };
  routes: ReadonlyArray<readonly [string, string[], number, unknown[]]>;
};

export const INTERFACE_TYPOGRAPHY: Record<MapInterface, InterfaceTypography> = {
  classic: {
    roadName: {
      font: ["Noto Sans Regular"],
      spacing: 275,
      letterSpacing: 0.012,
      // 10% smaller road names across all zoom levels
      size: ["interpolate", ["linear"], ["zoom"], 13, 9.45, 15, 11.25, 17, 13.95, 19, 16.2],
    },
    places: {
      "place-city": {
        font: ["Noto Sans Regular"],
        letterSpacing: 0.04,
        size: ["interpolate", ["linear"], ["zoom"], 4, 12, 8, 15, 12, 18, 15, 21],
      },
      "place-town": {
        font: ["Noto Sans Regular"],
        letterSpacing: 0.03,
        size: ["interpolate", ["linear"], ["zoom"], 8, 10, 11, 12, 14, 14.5, 16, 16.5],
      },
      "place-village": {
        font: ["Noto Sans Regular"],
        letterSpacing: 0.025,
        size: ["interpolate", ["linear"], ["zoom"], 12, 9, 14, 11, 16, 12.5],
      },
    },
    placeCentres: {
      font: ["Noto Sans Regular"],
      letterSpacing: 0.06,
      subLetterSpacing: 0.05,
    },
    routes: [
      ["route-motorway", ["Noto Sans Regular"], 260, ["interpolate", ["linear"], ["zoom"], 6, 12, 12, 15, 17, 18]],
      ["route-a", ["Noto Sans Regular"], 250, ["interpolate", ["linear"], ["zoom"], 8, 11, 12, 14, 17, 17]],
      ["route-b", ["Noto Sans Regular"], 285, ["interpolate", ["linear"], ["zoom"], 10, 10, 14, 13, 17, 15]],
    ],
  },
  google: {
    roadName: {
      font: ["Noto Sans Regular"],
      spacing: 290,
      letterSpacing: 0,
      size: ["interpolate", ["linear"], ["zoom"], 13, 10.5, 15, 12, 17, 13.5, 19, 15],
    },
    places: {
      "place-city": {
        font: ["Noto Sans Bold"],
        letterSpacing: 0.01,
        size: ["interpolate", ["linear"], ["zoom"], 4, 13, 8, 15, 12, 18, 15, 20],
      },
      "place-town": {
        font: ["Noto Sans Bold"],
        letterSpacing: 0.01,
        size: ["interpolate", ["linear"], ["zoom"], 8, 11, 11, 12.5, 14, 14, 16, 15.5],
      },
      "place-village": {
        font: ["Noto Sans Regular"],
        letterSpacing: 0.005,
        size: ["interpolate", ["linear"], ["zoom"], 12, 10, 14, 11.5, 16, 13],
      },
    },
    placeCentres: {
      font: ["Noto Sans Bold"],
      letterSpacing: 0.02,
      subLetterSpacing: 0.015,
    },
    routes: [
      ["route-motorway", ["Noto Sans Bold"], 280, ["interpolate", ["linear"], ["zoom"], 6, 11, 12, 13, 17, 15]],
      ["route-a", ["Noto Sans Bold"], 270, ["interpolate", ["linear"], ["zoom"], 8, 10.5, 12, 12.5, 17, 14.5]],
      ["route-b", ["Noto Sans Bold"], 300, ["interpolate", ["linear"], ["zoom"], 10, 10, 14, 11.5, 17, 13.5]],
    ],
  },
  uber: {
    roadName: {
      font: ["Noto Sans Bold"],
      spacing: 265,
      letterSpacing: 0.005,
      size: ["interpolate", ["linear"], ["zoom"], 13, 10.5, 15, 12.5, 17, 14.5, 19, 16.5],
    },
    places: {
      "place-city": {
        font: ["Noto Sans Bold"],
        letterSpacing: 0.015,
        size: ["interpolate", ["linear"], ["zoom"], 4, 13, 8, 16, 12, 19, 15, 22],
      },
      "place-town": {
        font: ["Noto Sans Bold"],
        letterSpacing: 0.015,
        size: ["interpolate", ["linear"], ["zoom"], 8, 11, 11, 13, 14, 15, 16, 17],
      },
      "place-village": {
        font: ["Noto Sans Regular"],
        letterSpacing: 0.01,
        size: ["interpolate", ["linear"], ["zoom"], 12, 10, 14, 12, 16, 13.5],
      },
    },
    placeCentres: {
      font: ["Noto Sans Bold"],
      letterSpacing: 0.03,
      subLetterSpacing: 0.025,
    },
    routes: [
      ["route-motorway", ["Noto Sans Bold"], 260, ["interpolate", ["linear"], ["zoom"], 6, 11.5, 12, 14, 17, 16.5]],
      ["route-a", ["Noto Sans Bold"], 255, ["interpolate", ["linear"], ["zoom"], 8, 11, 12, 13.5, 17, 15.5]],
      ["route-b", ["Noto Sans Bold"], 290, ["interpolate", ["linear"], ["zoom"], 10, 10, 14, 12.5, 17, 14.5]],
    ],
  },
};

export function applyMapTheme(map: maplibregl.Map, darkMode: boolean, mapInterface: MapInterface = "classic") {
  const mode: ThemeMode = darkMode ? "night" : "day";
  const paints = MAP_THEME_PAINTS[mapInterface][mode];
  for (const [layer, property, value] of paints) {
    if (map.getLayer(layer)) map.setPaintProperty(layer, property, value as never);
    if (layer === "road-name" && map.getLayer(SMART_ROAD_NAME_LAYER)) {
      map.setPaintProperty(SMART_ROAD_NAME_LAYER, property, value as never);
    }
  }

  const routeColors = ROUTE_THEME_COLORS[mapInterface][mode];
  if (map.getLayer("active-route-casing")) {
    map.setPaintProperty("active-route-casing", "line-color", routeColors.casing as never);
  }
  if (map.getLayer("active-route-line")) {
    map.setPaintProperty("active-route-line", "line-color", routeColors.line as never);
  }

  for (const [layer, minZoom] of ROAD_HIERARCHY_MIN_ZOOM) {
    if (map.getLayer(layer)) map.setLayerZoomRange(layer, minZoom, 24);
  }
  if (map.getLayer("road-local")) map.setLayerZoomRange("road-local", LOCAL_ROAD_MIN_ZOOM, 24);
  if (map.getLayer("road-local-casing")) map.setLayerZoomRange("road-local-casing", LOCAL_ROAD_MIN_ZOOM, 24);

  const typo = INTERFACE_TYPOGRAPHY[mapInterface];

  if (map.getLayer("road-name")) {
    map.setLayoutProperty("road-name", "text-font", typo.roadName.font);
    map.setLayoutProperty("road-name", "symbol-spacing", typo.roadName.spacing);
    map.setLayoutProperty("road-name", "text-padding", 0.5);
    map.setLayoutProperty("road-name", "text-allow-overlap", true);
    map.setLayoutProperty("road-name", "text-ignore-placement", false);
    map.setLayoutProperty("road-name", "text-optional", true);
    map.setLayoutProperty("road-name", "text-letter-spacing", typo.roadName.letterSpacing);
    map.setLayoutProperty("road-name", "text-size", typo.roadName.size);
    if (map.getLayer(SMART_ROAD_NAME_LAYER)) {
      map.setLayoutProperty("road-name", "visibility", "none");
    }
  }
  if (map.getLayer(SMART_ROAD_NAME_LAYER)) {
    map.setLayoutProperty(SMART_ROAD_NAME_LAYER, "text-font", typo.roadName.font);
    map.setLayoutProperty(SMART_ROAD_NAME_LAYER, "text-letter-spacing", typo.roadName.letterSpacing);
    map.setLayoutProperty(SMART_ROAD_NAME_LAYER, "text-size", typo.roadName.size);
  }

  for (const layer of PLACE_LAYERS) {
    if (map.getLayer(layer)) {
      const placeStyle = typo.places[layer];
      map.setLayoutProperty(layer, "text-font", placeStyle.font);
      map.setLayoutProperty(layer, "text-letter-spacing", placeStyle.letterSpacing);
      map.setLayoutProperty(layer, "text-size", placeStyle.size);
    }
  }
  for (const [layer, minZoom] of PLACE_MIN_ZOOM) {
    if (map.getLayer(layer)) map.setLayerZoomRange(layer, minZoom, 24);
  }

  if (map.getLayer("place-centre")) {
    map.setLayoutProperty("place-centre", "text-font", typo.placeCentres.font);
    map.setLayoutProperty("place-centre", "text-letter-spacing", typo.placeCentres.letterSpacing);
  }
  if (map.getLayer("place-centre-sub")) {
    map.setLayoutProperty("place-centre-sub", "text-font", typo.placeCentres.font);
    map.setLayoutProperty("place-centre-sub", "text-letter-spacing", typo.placeCentres.subLetterSpacing);
  }

  for (const [layer, font, spacing, size] of typo.routes) {
    if (map.getLayer(layer)) {
      map.setLayoutProperty(layer, "text-font", font);
      map.setLayoutProperty(layer, "symbol-spacing", spacing);
      map.setLayoutProperty(layer, "text-size", size);
      map.setLayoutProperty(layer, "symbol-placement", "line-center");
      map.setLayoutProperty(layer, "text-rotation-alignment", "viewport");
      map.setLayoutProperty(layer, "text-pitch-alignment", "viewport");
      map.setLayoutProperty(layer, "text-rotate", 0);
      map.setLayoutProperty(layer, "text-allow-overlap", false);
      map.setLayoutProperty(layer, "text-ignore-placement", false);
    }
  }
  for (const [layer, minZoom] of ROUTE_SHIELD_MIN_ZOOM) {
    if (map.getLayer(layer)) map.setLayerZoomRange(layer, minZoom, 24);
  }
}
