import type maplibregl from "maplibre-gl";

/**
 * Cold-start helpers for the live offer view. The first offer of a session used to wait for
 * new connections to postcodes.io and OSRM, for zoomed-out map tiles that had never been
 * fetched, and for the map to re-read every loaded tile when the offer's label layer was added.
 */

export const OFFER_PLACE_LAYER = "live-offer-place-names";
/** Villages, suburbs, neighbourhoods and hamlets. The base style shows villages only from zoom 12 and has no suburb layer. */
const OFFER_PLACE_CLASSES = ["village", "suburb", "quarter", "neighbourhood", "hamlet"];
const OFFER_PLACE_MINZOOM = 9;

/**
 * Adds the offer's extra place-name layer once, invisible. Showing it later is a paint change,
 * which is instant; adding a layer or changing a zoom range makes MapLibre re-read every loaded tile.
 * It never blocks other labels, and only appears where there is room.
 */
export function ensureOfferPlaceLayer(map: maplibregl.Map) {
  if (map.getLayer(OFFER_PLACE_LAYER)) return;
  const village = map.getLayer("place-village") as maplibregl.SymbolLayerSpecification | undefined;
  if (!village) return;
  map.addLayer({
    id: OFFER_PLACE_LAYER,
    type: "symbol",
    source: village.source,
    "source-layer": village["source-layer"] ?? "place",
    minzoom: OFFER_PLACE_MINZOOM,
    filter: ["in", ["get", "class"], ["literal", OFFER_PLACE_CLASSES]],
    layout: {
      "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]],
      "text-font": ["Noto Sans Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 9, 12.5, 12, 14, 15, 16],
      "text-letter-spacing": 0.03,
      "text-padding": 4,
      "text-ignore-placement": true,
    },
    paint: { "text-opacity": 0, "text-color": "#3d4a50", "text-halo-color": "#efede5", "text-halo-width": 1.4 },
  }, "place-village");
}

/** Minor roads and street names are faded while a ride is shown, so area names stand out (day and night). */
// Only local roads fade. Motorways, A roads (trunk/primary) and B roads (secondary)
// keep their lines and their names.
const MAJOR_ROAD_NAME_OPACITY = [
  "match", ["get", "roadClass"],
  ["motorway", "trunk", "primary", "secondary"], 1,
  0,
] as const;
const FADED_LAYERS: [string, "line-opacity" | "text-opacity", unknown][] = [
  ["road-local", "line-opacity", 0.25],
  ["road-local-casing", "line-opacity", 0.15],
  ["road-name-smart", "text-opacity", MAJOR_ROAD_NAME_OPACITY],
  // The bold area-name layer already draws every village; hide the small copies underneath.
  ["place-village", "text-opacity", 0],
];
// Zoomed out, only villages and suburbs show; smaller hamlets and neighbourhoods join from
// zoom 12, so names don't pile on top of each other.
const AREA_NAME_OPACITY = [
  "step", ["zoom"],
  ["match", ["get", "class"], ["village", "suburb"], 1, 0],
  12, 1,
] as const;
const savedPaint = new WeakMap<maplibregl.Map, Map<string, unknown>>();

function isLightColour(value: unknown) {
  if (typeof value !== "string") return false;
  const hex = value.trim().match(/^#([0-9a-f]{6})/i)?.[1];
  if (!hex) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

/**
 * Shows or hides the offer place names in the current theme's colours (bolder and with a heavier
 * halo at night), and fades minor roads and street names while a ride is shown. All paint changes,
 * so it is instant.
 */
export function setOfferPlaceNames(map: maplibregl.Map, visible: boolean) {
  ensureOfferPlaceLayer(map);
  if (!map.getLayer(OFFER_PLACE_LAYER)) return;
  if (visible && map.getLayer("place-village")) {
    const colour = map.getPaintProperty("place-village", "text-color");
    const night = isLightColour(colour);
    map.setPaintProperty(OFFER_PLACE_LAYER, "text-color", night ? "#f1f7fa" : (colour as string | undefined) ?? "#2c302e");
    map.setPaintProperty(OFFER_PLACE_LAYER, "text-halo-color", night ? "#05090b" : ((map.getPaintProperty("place-village", "text-halo-color") as string | undefined) ?? "#f1efe8"));
    map.setPaintProperty(OFFER_PLACE_LAYER, "text-halo-width", night ? 2.4 : 1.8);
  }
  map.setPaintProperty(OFFER_PLACE_LAYER, "text-opacity", visible ? AREA_NAME_OPACITY as never : 0);

  let saved = savedPaint.get(map);
  if (!saved) { saved = new Map(); savedPaint.set(map, saved); }
  for (const [layer, property, faded] of FADED_LAYERS) {
    if (!map.getLayer(layer)) continue;
    const key = `${layer}|${property}`;
    if (visible) {
      if (!saved.has(key)) saved.set(key, map.getPaintProperty(layer, property));
      map.setPaintProperty(layer, property, faded as never);
    } else if (saved.has(key)) {
      map.setPaintProperty(layer, property, saved.get(key) as never);
      saved.delete(key);
    }
  }
}

const POSTCODES_IO_PING = "https://api.postcodes.io/outcodes/WV1";
const OSRM_PING = "https://router.project-osrm.org/nearest/v1/driving/-2.1288,52.5862";

/** Opens the connections an offer needs (postcodes.io, OSRM) so the first offer doesn't pay for them. */
export function warmOfferServices() {
  const init: RequestInit = { headers: { Accept: "application/json" }, cache: "no-store" };
  void fetch(POSTCODES_IO_PING, init).catch(() => undefined);
  void fetch(OSRM_PING, init).catch(() => undefined);
}

function tileXY(longitude: number, latitude: number, zoom: number) {
  const n = 2 ** zoom;
  const x = Math.floor((longitude + 180) / 360 * n);
  const rad = latitude * Math.PI / 180;
  const y = Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n);
  return { x, y };
}

/** Tile addresses for the zoomed-out views an offer uses (zoom 10–12, 3×3 around the car). */
export function offerTileUrls(template: string, longitude: number, latitude: number) {
  const urls: string[] = [];
  for (const zoom of [10, 11, 12]) {
    const { x, y } = tileXY(longitude, latitude, zoom);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        urls.push(template.replace("{z}", String(zoom)).replace("{x}", String(x + dx)).replace("{y}", String(y + dy)));
      }
    }
  }
  return urls;
}

/**
 * Fetches those tiles once so the app's offline cache holds them before the first offer arrives.
 * Tiles already saved come straight from the cache, so later sessions cost nothing.
 */
export async function prefetchOfferTiles(map: maplibregl.Map, longitude: number, latitude: number) {
  const source = map.getSource("openmaptiles") as (maplibregl.VectorTileSource & { tiles?: string[] }) | undefined;
  const template = source?.tiles?.[0];
  if (!template) return;
  for (const url of offerTileUrls(template, longitude, latitude)) {
    // One at a time, so the map's own tile requests always come first.
    await fetch(url).catch(() => undefined);
  }
}
