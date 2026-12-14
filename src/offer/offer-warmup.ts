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
      "text-font": ["Noto Sans Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 9, 9.5, 12, 10.5, 15, 12],
      "text-letter-spacing": 0.03,
      "text-padding": 4,
      "text-ignore-placement": true,
    },
    paint: { "text-opacity": 0, "text-color": "#3d4a50", "text-halo-color": "#efede5", "text-halo-width": 1.4 },
  }, "place-village");
}

/** Shows or hides the offer place names, in the current theme's village colours. */
export function setOfferPlaceNames(map: maplibregl.Map, visible: boolean) {
  ensureOfferPlaceLayer(map);
  if (!map.getLayer(OFFER_PLACE_LAYER)) return;
  if (visible && map.getLayer("place-village")) {
    for (const name of ["text-color", "text-halo-color", "text-halo-width"] as const) {
      const value = map.getPaintProperty("place-village", name);
      if (value !== undefined) map.setPaintProperty(OFFER_PLACE_LAYER, name, value);
    }
  }
  map.setPaintProperty(OFFER_PLACE_LAYER, "text-opacity", visible ? 0.9 : 0);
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
