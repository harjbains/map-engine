import type { Destination } from "../lib/geocoding";
import type { OfflinePack } from "../lib/offline";
import type { CalculatedRoute } from "../lib/routing";
import type { Point } from "../lib/driving";
import type { RouteProfile } from "../lib/route-engine-core";

export type AverageSpeedZoneColor = "amber" | "cyan" | "magenta" | "lime";

export type MapInterface = "classic" | "google" | "uber";

export type MapInterfaceOption = {
  id: MapInterface;
  label: string;
  subtitle: string;
  swatches: {
    day: { land: string; road: string; water: string; accent: string };
    night: { land: string; road: string; water: string; accent: string };
  };
};

export const MAP_INTERFACES: readonly MapInterfaceOption[] = [
  {
    id: "classic",
    label: "Current",
    subtitle: "UK road atlas",
    swatches: {
      day: { land: "#f1efe8", road: "#3f7f54", water: "#bddfec", accent: "#367dbf" },
      night: { land: "#0b0f11", road: "#4f9a68", water: "#143247", accent: "#347fc2" },
    },
  },
  {
    id: "google",
    label: "Google Maps",
    subtitle: "Roboto · Google",
    swatches: {
      day: { land: "#f1f3f4", road: "#f8c465", water: "#9fd3f7", accent: "#1a73e8" },
      night: { land: "#242f3e", road: "#d59563", water: "#17263c", accent: "#8ab4f8" },
    },
  },
  {
    id: "uber",
    label: "Uber Mapping",
    subtitle: "Uber Move · clean",
    swatches: {
      day: { land: "#f3f3f3", road: "#ffffff", water: "#c1dcf0", accent: "#276ef1" },
      night: { land: "#141414", road: "#474747", water: "#0e1b2b", accent: "#276ef1" },
    },
  },
] as const;

export function normalizeMapInterface(value: unknown): MapInterface {
  if (value === "google" || value === "uber" || value === "classic") return value;
  return "classic";
}

export function normalizeStreetNameDensity(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 55;
  return Math.max(0, Math.min(100, Math.round(numeric / 5) * 5));
}

export function normalizeGoodRatePence(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(numeric)) return 90;
  return Math.max(50, Math.min(200, Math.round(numeric / 5) * 5));
}

export type SafetyOverlayToggleKey =
  | "showTrafficSignals"
  | "showSpeedCameras"
  | "showAverageSpeedZones"
  | "showRoadClosures"
  | "showRoadworks"
  | "showBusLanes"
  | "showSpeedBumps"
  | "showOneWayArrows"
  | "showTurnRestrictions"
  | "showNoEntry"
  | "showRailCrossings"
  | "showDimensionLimits"
  | "showAccessZones"
  | "showRoadSpeedLimits"
  | "showDriverAmenities";

export type Settings = {
  mapInterface: MapInterface;
  darkMode: boolean;
  default3d: boolean;
  autoZoom: boolean;
  autoRefreshLocation: boolean;
  showSpeed: boolean;
  showBuildings: boolean;
  showTrafficSignals: boolean;
  showSpeedCameras: boolean;
  showAverageSpeedZones: boolean;
  averageSpeedZoneColor: AverageSpeedZoneColor;
  showRoadClosures: boolean;
  showRoadworks: boolean;
  showBusLanes: boolean;
  showSpeedBumps: boolean;
  showOneWayArrows: boolean;
  showTurnRestrictions: boolean;
  showNoEntry: boolean;
  showRailCrossings: boolean;
  showDimensionLimits: boolean;
  showAccessZones: boolean;
  showRoadSpeedLimits: boolean;
  showDriverAmenities: boolean;
  showLandmarks: boolean;
  showPickups: boolean;
  liveTraffic: boolean;
  postcodeWatermark: boolean;
  trafficSensitivity: number;
  streetNameDensity: number;
  routeProfile: RouteProfile;
  pitch: number;
  /** How long a live offer stays on the map before it hides itself. */
  offerDisplaySeconds: number;
  /** Set once saved settings from the old 20 second default have been shortened. */
  offerSecondsShortened: boolean;
  offerPinPostcodes: boolean;
  /** Rides at or above this many pence per mile (pickup + trip) show green, below it dark red. */
  goodRatePence: number;
  /** Driving screen shows only the map and a wide JOB button; hold JOB to show the other controls. */
  cleanScreen: boolean;
};

export type VehicleFix = Point & {
  accuracy: number;
  speedMph: number;
  bearing: number;
};

export type DestinationFavourites = {
  home?: Destination;
  hagleyRoad?: Destination;
};

export type ActiveRoute = CalculatedRoute & { destination: Destination };

export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export const DEFAULT_SETTINGS: Settings = {
  mapInterface: "classic",
  darkMode: false,
  default3d: true,
  autoZoom: true,
  autoRefreshLocation: true,
  showSpeed: true,
  showBuildings: true,
  showTrafficSignals: true,
  showSpeedCameras: true,
  showAverageSpeedZones: true,
  averageSpeedZoneColor: "magenta",
  showRoadClosures: true,
  showRoadworks: true,
  showBusLanes: true,
  showSpeedBumps: false,
  showOneWayArrows: false,
  showTurnRestrictions: false,
  showNoEntry: false,
  showRailCrossings: false,
  showDimensionLimits: false,
  showAccessZones: false,
  showRoadSpeedLimits: false,
  showDriverAmenities: false,
  showLandmarks: true,
  showPickups: true,
  liveTraffic: true,
  postcodeWatermark: true,
  trafficSensitivity: 55,
  streetNameDensity: 55,
  routeProfile: "fast",
  pitch: 55,
  offerDisplaySeconds: 10,
  offerSecondsShortened: true,
  offerPinPostcodes: true,
  goodRatePence: 90,
  cleanScreen: true,
};

export const STORAGE_KEYS = {
  settings: "map-engine-settings-v1",
  offlinePack: "map-engine-offline-pack-v1",
  destinationHistory: "map-engine-destination-history-v1",
  destinationFavourites: "map-engine-destination-favourites-v1",
  pickupHistory: "map-engine-pickup-history-v1",
  locationGranted: "map-engine-location-granted-v1",
} as const;

export const APP_VERSION = "v3.11.3";
/** Which copy of the site this is: Current at the site base (/ on Cloudflare, /map-engine/ on GitHub Pages), Beta at <base>beta/. */
export const BUILD_CHANNEL: "current" | "beta" = typeof __BUILD_CHANNEL__ !== "undefined" && __BUILD_CHANNEL__ === "beta" ? "beta" : "current";
export const IS_BETA = BUILD_CHANNEL === "beta";
/** The other copy's address, for the Current/Beta switch in Settings. */
export function channelUrl(channel: "current" | "beta") {
  const base = typeof window === "undefined" ? "/map-engine/" : window.location.pathname.replace(/beta\/.*$/, "").replace(/[^/]*$/, "");
  return channel === "beta" ? `${base}beta/` : base;
}
export const ROUTE_TIMEOUT_MS = 18_000;
export const DEFAULT_START = { longitude: -2.152557, latitude: 52.556476, zoom: 15.3 } as const;

export type { Destination, OfflinePack };
