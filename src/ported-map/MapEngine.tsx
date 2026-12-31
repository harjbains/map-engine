"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import maplibregl from "maplibre-gl";
import { dynamicZoom, acceptsPositionUpdate, bindCompassHeading, plausibleGpsStep, smooth, smoothBearing, toMph, type Point } from "./lib/driving";
import type { PostcodeGroupId } from "./lib/birmingham-postcodes";
import { extractTileAverageSpeedZones, fetchSafetyFeatures, readCachedSafetyFeatures, type SafetyFeatureCollection } from "./lib/safety";
import { pickupFeatureCollection, readPickupHistory, recordPickupAt } from "./lib/pickup-history";
import { ensurePickupLayers, setPickupData, setPickupVisibility } from "./map-engine/pickup-layers";
import { CompassStrip } from "./map-engine/CompassStrip";
import { DestinationSearch } from "./map-engine/DestinationSearch";
import { MapHeader } from "./map-engine/MapHeader";
import { MapLegend } from "./map-engine/MapLegend";
import { PostcodeLookup } from "./map-engine/PostcodeLookup";
import { PostcodeWatermark } from "./map-engine/PostcodeWatermark";
import { SettingsPanel } from "./map-engine/SettingsPanel";
import { V3UberOverlay } from "../map/V3UberOverlay";
import type { UberDashboard, WeeklySummary } from "../uber/types";
import type { EarningsTransition } from "../uber/milestones";
import { acceptRide, EMPTY_RIDE_PLAN, isPlanStop, loadRidePlan, pickedUp, RIDE_DESTINATION_SUFFIX, rideOnPosition, saveRidePlan, startRideNow, type RideAction, type RidePlan, type RideStops } from "../offer/ride-plan";
import { offerRideStops } from "../offer/offer-ride-stops";
import { acceptIsFresh, markAcceptHandled } from "../offer/accept-handled";
import { DEFAULT_SETTINGS, DEFAULT_START, IS_BETA, ROUTE_TIMEOUT_MS, STORAGE_KEYS, normalizeMapInterface, normalizeGoodRatePence, normalizeStreetNameDensity, type ActiveRoute, type Destination, type DestinationFavourites, type InstallPromptEvent, type OfflinePack, type Settings, type VehicleFix } from "./map-engine/config";
import { bearingBetween, distanceFromRouteMetres, distanceKm, followZoomTarget, getAreaViewActive, headingDifference, liveRouteProgress, mapCentre, matchesRoadOfTravel, nearestLocality, nearestNamedRoad, positionVehicleMarker, roadFeatureLabel, subscribeAreaView, toggleAreaView, vehicleScreenOffset } from "./map-engine/map-navigation";
import { applyTrafficSensitivity, collapseAttributionControl, ensureRouteLayers, ensureTrafficLayer, formatMiles, setAreaViewMode, setRouteData, setTrafficVisibility, trafficSensitivityThresholds, waitForMapStyle } from "./map-engine/map-routing-layers";
import { applyMapTheme, getBrowserThemeColor, ROUTE_THEME_COLORS } from "./map-engine/map-theme";
import { ensureSmartRoadNameLayer, updateSmartRoadNames, type LabelAnchor } from "./map-engine/street-label-engine";
import { ensurePostcodeLayers, postcodeGroupBounds, setPostcodeOverlay } from "./map-engine/postcode-layers";
import { activeAverageSpeedZoneNearPoint, applySafetyLayerVisibility, ensureSafetyLayers, mergeSafetyData, setAverageSpeedZoneData, setSafetyData, speedLimitNearPoint } from "./map-engine/safety-layers";
import { loadAverageSpeedZones } from "./lib/average-speed-zones";
import { useTraffic } from "./map-engine/useTraffic";
import { useLandmarks } from "./map-engine/useLandmarks";
import { useViewDebugHud } from "./map-engine/useViewDebugHud";
import { clearLandmarkChips, setLandmarkChips } from "./map-engine/landmark-layers";
import type { RouteOptionEntry } from "./lib/route-graph";
import type { RouteProfile } from "./lib/route-engine-core";
import { styleJsonUrl } from "./lib/mapbox-client";
import { ensureOfferPlaceLayer, prefetchOfferTiles, setOfferPlaceNames, warmOfferServices } from "../offer/offer-warmup";
import { badges, OfferOnMap } from "../offer/OfferOnMap.js";
import type { OfferSnapshot } from "../offer/types.js";
import { mapResourceUrl } from "./lib/map-resource-url";

/** Beta: within this distance of A the ride route switches to B. */


/** A and B pins for the ride route, like the ones on the ride view; tapping A switches the route to B. */
function rideRoutePin(letter: "A" | "B", onTap?: () => void) {
  const element = document.createElement("div");
  element.className = `offer-pin ${letter === "A" ? "pickup" : "destination"}`;
  element.textContent = letter;
  if (onTap) {
    const hint = document.createElement("span");
    hint.className = "offer-pin-postcode";
    hint.textContent = "Tap for B";
    element.append(hint);
    element.style.cursor = "pointer";
    element.title = "Route on to B";
    element.addEventListener("click", (event) => { event.stopPropagation(); onTap(); });
  }
  return element;
}

const ROUTE_PROFILE_LABELS: Record<RouteProfile, string> = { fast: "Fast", short: "Short", "avoid-lanes": "Avoid lanes" };
const ROAD_LAYERS = ["road-motorway", "road-a", "road-b", "road-local"];
const MAX_ACCEPTED_ACCURACY_METRES = 160;
const AUTO_RECENTER_IDLE_MS = 8_000;
const GPS_STALE_WATCHDOG_MS = 10_000;

export default function MapEngine({ dashboard, preview, onSaveTodayEarnings, onSaveMileage, onSavePlan, onLoadHistory, onChangeDate, onSignOut, onStartShift, onEndShift, onUpdateShift, onDeleteShift, transition, latestOffer = null, latestOfferIsNew = true }: {
  dashboard: UberDashboard | null; preview: boolean;
  /** Newest live offer from UberIntel (or the ?offer=demo dummy). Shown on the map when it arrives. */
  latestOffer?: OfferSnapshot | null;
  latestOfferIsNew?: boolean;
  onSaveTodayEarnings: (previewPence: number) => Promise<UberDashboard>;
  onSaveMileage: (milesTenths: number) => Promise<UberDashboard>;
  onSavePlan: (amTargets: number[], pmTargets: number[]) => Promise<UberDashboard>;
  onLoadHistory: () => Promise<WeeklySummary[]>;
  onChangeDate?: (date: string | null) => void;
  onSignOut: () => Promise<void>;
  onStartShift: (shiftType: 'am' | 'pm', startEarnings: number) => Promise<UberDashboard>;
  onEndShift: (shiftId: string, endEarnings: number) => Promise<UberDashboard>;
  onUpdateShift?: (shiftId: string, updates: any) => Promise<UberDashboard>;
  onDeleteShift?: (shiftId: string) => Promise<UberDashboard>;
  transition: EarningsTransition | null;
}) {
  const lastPositionTimestampRef = useRef<number>(0);
  const locationFailedRef = useRef(false);
  const mapNode = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const vehicleElementRef = useRef<HTMLDivElement>(null);
  const latestFixRef = useRef<VehicleFix | null>(null);
  const lastGoodFixAtRef = useRef<number>(0);
  const watchRef = useRef<number | null>(null);
  const orientationBoundRef = useRef(false);
  const locationActiveRef = useRef(false);
  const roadQueryTimerRef = useRef<number | null>(null);
  const autoRecenterTimerRef = useRef<number | null>(null);
  const deviceHeadingRef = useRef<number | null>(null);
  const smoothedRef = useRef<{ lat: number | null; lon: number | null; speed: number | null; bearing: number | null }>({ lat: null, lon: null, speed: null, bearing: null });
  const settingsRef = useRef(DEFAULT_SETTINGS);
  const styleEpochRef = useRef(0);
  const themeKeyRef = useRef<string | null>(null);
  const followRef = useRef(false);
  const is3dRef = useRef(true);
  const abortPackRef = useRef<AbortController | null>(null);
  const destinationSearchAbortRef = useRef<AbortController | null>(null);
  const destinationInputRef = useRef<HTMLInputElement>(null);
  const routeAbortRef = useRef<AbortController | null>(null);
  const destinationMarkerRef = useRef<maplibregl.Marker | null>(null);
  const lastViewUpdateRef = useRef(0);
  const manualZoomRef = useRef<number | null>(null);
  const safetyDataRef = useRef<SafetyFeatureCollection | null>(null);
  /** Routed zones + tile fallback for zones not routed yet. Drawn from its own source. */
  const averageZoneDataRef = useRef<SafetyFeatureCollection | null>(null);
  const cameraAlertRef = useRef<{ id: string; since: number; distanceM: number; averageSpeed: boolean } | null>(null);
  const avgZoneHoldRef = useRef<{ zone: { label: string; speedLimit: number | null; roadName: string | null }; until: number } | null>(null);
  const currentRoadRef = useRef<string | null>(null);
  const activeRouteRef = useRef<ActiveRoute | null>(null);
  const streetLabelAnchorsRef = useRef<Map<string, LabelAnchor>>(new Map());
  const lastStreetLabelUpdateRef = useRef(0);
  const openPostcodeGroupRef = useRef<PostcodeGroupId | null>(null);
  const scheduleSafetyRefreshRef = useRef<((delayMs?: number) => void) | null>(null);
  const lastSafetyCentreRef = useRef<Point | null>(null);
  const deviatedSinceRef = useRef(0);
  const reroutingRef = useRef(false);
  const rerouteCooldownUntilRef = useRef(0);
  const pickupNoticeTimerRef = useRef<number | null>(null);
  const areaActive = useSyncExternalStore(subscribeAreaView, getAreaViewActive, getAreaViewActive);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [is3d, setIs3d] = useState(true);
  const [follow, setFollow] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dashboardOpenTrigger, setDashboardOpenTrigger] = useState(0);
  const [legendOpen, setLegendOpen] = useState(false);
  const [locationState, setLocationState] = useState<"idle" | "requesting" | "active" | "denied" | "unavailable">("idle");
  const [fix, setFix] = useState<VehicleFix | null>(null);
  /**
   * Beta: rides being driven (Navigate to A, or started by the phone seeing an accept). Arriving within
   * 100 m of A (or tapping A / A → B) routes on to B; arriving at B starts the next queued ride.
   */
  const ridePlanRef = useRef<RidePlan>(IS_BETA ? loadRidePlan() : { ...EMPTY_RIDE_PLAN });
  const [ridePlan, setRidePlanState] = useState<RidePlan>(ridePlanRef.current);
  const rideActionRef = useRef<(action: RideAction | null) => void>(() => {});
  const setRidePlan = useCallback((plan: RidePlan) => {
    ridePlanRef.current = plan;
    setRidePlanState(plan);
    saveRidePlan(plan);
  }, []);
  const [currentRoad, setCurrentRoad] = useState<string | null>(null);
  const [currentLocality, setCurrentLocality] = useState<string | null>(null);
  const [speedLimitMph, setSpeedLimitMph] = useState<number | null>(null);
  const [averageSpeedZone, setAverageSpeedZone] = useState<{ label: string; speedLimit: number | null; roadName: string | null } | null>(null);
  const [cameraAlert, setCameraAlert] = useState<{ id: string; since: number; distanceM: number; averageSpeed: boolean } | null>(null);
  const [mapMessage, setMapMessage] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [offlinePack, setOfflinePack] = useState<OfflinePack | null>(null);
  const [packRadius, setPackRadius] = useState(12);
  const [packProgress, setPackProgress] = useState<{ done: number; total: number } | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [viewBearing, setViewBearing] = useState(-12);
  const [searchOpen, setSearchOpen] = useState(false);
  const [destinationQuery, setDestinationQuery] = useState("");
  const [destinationResults, setDestinationResults] = useState<Destination[]>([]);
  const [recentDestinations, setRecentDestinations] = useState<Destination[]>([]);
  const [destinationFavourites, setDestinationFavourites] = useState<DestinationFavourites>({});
  const [destinationSearching, setDestinationSearching] = useState(false);
  const [destinationSearchAttempted, setDestinationSearchAttempted] = useState(false);
  const [destinationSearchError, setDestinationSearchError] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<ActiveRoute | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeClock, setRouteClock] = useState(0);
  const [routeOptions, setRouteOptions] = useState<RouteOptionEntry[] | null>(null);
  const routeOptionsRef = useRef<RouteOptionEntry[] | null>(null);
  const [routeDetailsOpen, setRouteDetailsOpen] = useState(false);
  const [openPostcodeGroup, setOpenPostcodeGroup] = useState<PostcodeGroupId | null>(null);
  const [pickupNotice, setPickupNotice] = useState<string | null>(null);
  const [pickupClock, setPickupClock] = useState(0);
  const [shownOfferId, setShownOfferId] = useState<string | null>(null);
  // Opened with the JOB button: stays until JOB (or ×) is pressed again, with no auto-hide timer.
  const [offerPinned, setOfferPinned] = useState(false);
  const offerActiveRef = useRef(false);
  offerActiveRef.current = shownOfferId !== null;

  openPostcodeGroupRef.current = openPostcodeGroup;
  activeRouteRef.current = activeRoute;

  const traffic = useTraffic({ mapRef, latestFixRef, mapReady, enabled: settings.liveTraffic, online });
  const landmarks = useLandmarks({ fix, roadName: currentRoad, mapReady, enabled: settings.showLandmarks, online, route: activeRoute });
  useViewDebugHud(mapRef, mapReady);

  useEffect(() => {
    const map = mapRef.current;
    if (map && mapReady) setLandmarkChips(map, settings.showLandmarks && !areaActive ? landmarks.visible : []);
  }, [mapReady, landmarks.visible, settings.showLandmarks, areaActive]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.isStyleLoaded()) return;
    setAreaViewMode(map, areaActive);
  }, [areaActive, mapReady]);

  useEffect(() => clearLandmarkChips, []);

  const changeFollow = useCallback((next: boolean) => {
    followRef.current = next;
    setFollow(next);
    if (next && autoRecenterTimerRef.current !== null) {
      window.clearTimeout(autoRecenterTimerRef.current);
      autoRecenterTimerRef.current = null;
    }
  }, []);

  const recenterToLatestFix = useCallback(() => {
    const map = mapRef.current;
    const latest = latestFixRef.current;
    if (!latest || !map) return;
    manualZoomRef.current = null;
    changeFollow(true);
    map.stop();
    map.easeTo({
      center: [latest.longitude, latest.latitude],
      offset: vehicleScreenOffset(map),
      bearing: latest.bearing,
      pitch: is3dRef.current ? settingsRef.current.pitch : 0,
      zoom: settingsRef.current.autoZoom ? dynamicZoom(latest.speedMph) : map.getZoom(),
      duration: 420,
      essential: true,
    });
  }, [changeFollow]);

  const scheduleAutoRecenter = useCallback(() => {
    if (autoRecenterTimerRef.current !== null) {
      window.clearTimeout(autoRecenterTimerRef.current);
      autoRecenterTimerRef.current = null;
    }
    if (!settingsRef.current.autoRefreshLocation) return;
    autoRecenterTimerRef.current = window.setTimeout(() => {
      autoRecenterTimerRef.current = null;
      if (!settingsRef.current.autoRefreshLocation) return;
      if (getAreaViewActive() || openPostcodeGroupRef.current !== null || offerActiveRef.current) return;
      if (!followRef.current && latestFixRef.current) {
        recenterToLatestFix();
      }
    }, AUTO_RECENTER_IDLE_MS);
  }, [recenterToLatestFix]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch, avgColorMigratedV2: true } as Settings & { avgColorMigratedV2?: boolean };
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(next));
      return next;
    });
  }, []);

  const reapplyMapTheme = useCallback(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const key = `${styleEpochRef.current}:${settingsRef.current.mapInterface}:${settingsRef.current.darkMode ? "night" : "day"}`;
    if (themeKeyRef.current === key) return;
    themeKeyRef.current = key;
    // A ride on screen has faded roads and recoloured area names: undo that first so the new
    // theme's own values are what get saved and restored, then apply the ride look again.
    const rideShown = offerActiveRef.current;
    if (rideShown) setOfferPlaceNames(map, false);
    applyMapTheme(map, settingsRef.current.darkMode, settingsRef.current.mapInterface);
    if (rideShown) setOfferPlaceNames(map, true);
  }, []);

  const refreshStreetLabels = useCallback((force = false) => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const now = performance.now();
    if (!force && now - lastStreetLabelUpdateRef.current < 140) return;
    lastStreetLabelUpdateRef.current = now;
    streetLabelAnchorsRef.current = updateSmartRoadNames(map, {
      density: settingsRef.current.streetNameDensity,
      currentRoad: currentRoadRef.current,
      vehiclePoint: latestFixRef.current,
      activeRoute: activeRouteRef.current,
      previousAnchors: streetLabelAnchorsRef.current,
    });
  }, []);

  useEffect(() => {
    const initialiseFromBrowserStorage = () => {
      try {
        const saved = localStorage.getItem(STORAGE_KEYS.settings);
        if (saved) {
          const parsed = JSON.parse(saved) as Partial<Settings> & { mapStyle?: unknown; atlasMode?: unknown; avgColorMigratedV2?: boolean };
          if (!parsed.avgColorMigratedV2) {
            parsed.averageSpeedZoneColor = "magenta";
            parsed.avgColorMigratedV2 = true;
          }
          // Once per screen: the old 20 seconds was too long. A later choice in Settings is kept.
          if (!parsed.offerSecondsShortened) {
            parsed.offerDisplaySeconds = Math.min(parsed.offerDisplaySeconds ?? 10, 10);
            parsed.offerSecondsShortened = true;
          }
          const next = {
            ...DEFAULT_SETTINGS,
            ...parsed,
            mapInterface: normalizeMapInterface(parsed.mapInterface),
            streetNameDensity: normalizeStreetNameDensity(parsed.streetNameDensity),
            goodRatePence: normalizeGoodRatePence(parsed.goodRatePence),
          } as Settings & { mapStyle?: unknown; atlasMode?: unknown; xmasTheme?: unknown };
          delete next.mapStyle;
          delete next.atlasMode;
          delete next.xmasTheme;
          setSettings(next);
          settingsRef.current = next;
          setIs3d(next.default3d);
          is3dRef.current = next.default3d;
          localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ ...next, avgColorMigratedV2: true }));
        }
        const pack = localStorage.getItem(STORAGE_KEYS.offlinePack);
        if (pack) setOfflinePack(JSON.parse(pack) as OfflinePack);
        const destinationHistory = localStorage.getItem(STORAGE_KEYS.destinationHistory);
        if (destinationHistory) {
          const savedDestinations = JSON.parse(destinationHistory) as Destination[];
          if (Array.isArray(savedDestinations)) setRecentDestinations(savedDestinations.slice(0, 10));
        }
        const destinationFavourites = localStorage.getItem(STORAGE_KEYS.destinationFavourites);
        if (destinationFavourites) setDestinationFavourites(JSON.parse(destinationFavourites) as DestinationFavourites);
      } catch { /* Ignore corrupt local preferences and use safe defaults. */ }
      setOnline(navigator.onLine);
    };
    const initialiseTimer = window.setTimeout(initialiseFromBrowserStorage, 0);
    const onlineHandler = () => setOnline(true);
    const offlineHandler = () => setOnline(false);
    window.addEventListener("online", onlineHandler);
    window.addEventListener("offline", offlineHandler);
    const refreshUrl = new URL(window.location.href);
    if (refreshUrl.searchParams.has("map-engine-refresh")) {
      refreshUrl.searchParams.delete("map-engine-refresh");
      window.history.replaceState(window.history.state, "", `${refreshUrl.pathname}${refreshUrl.search}${refreshUrl.hash}`);
    }
    navigator.serviceWorker?.register("/sw.js", { updateViaCache: "none" })
      .then((registration) => registration.update())
      .catch(() => setMapMessage("Offline app storage could not be started."));
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", onPageShow);
    const installHandler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", installHandler);
    return () => {
      window.clearTimeout(initialiseTimer);
      window.removeEventListener("online", onlineHandler);
      window.removeEventListener("offline", offlineHandler);
      window.removeEventListener("beforeinstallprompt", installHandler);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  useEffect(() => {
    settingsRef.current = settings;
    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (metaTheme) metaTheme.content = getBrowserThemeColor(settings.darkMode, settings.mapInterface);
    const map = mapRef.current;
    if (map) {
      applyTrafficSensitivity(map, settings.trafficSensitivity);
      setTrafficVisibility(map, settings.liveTraffic && traffic.configured === true && online);
      if (map.isStyleLoaded()) {
        reapplyMapTheme();
        refreshStreetLabels(true);
        if (map.getLayer("building-3d")) {
          map.setLayoutProperty("building-3d", "visibility", settings.showBuildings && is3d ? "visible" : "none");
        }
        applySafetyLayerVisibility(map, settings);
      }
    }
  }, [settings, is3d, traffic.configured, online, mapReady, reapplyMapTheme, refreshStreetLabels]);

  useEffect(() => {
    if (mapReady) refreshStreetLabels(true);
  }, [mapReady, currentRoad, activeRoute, settings.streetNameDensity, refreshStreetLabels]);

  // Apply 3D/2D tilt pitch immediately whenever Default 3D view or 3D pitch changes (even when not actively following GPS)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || areaActive || openPostcodeGroupRef.current !== null) return;
    const targetPitch = is3d ? settings.pitch : 0;
    if (Math.abs(map.getPitch() - targetPitch) > 0.5) {
      map.easeTo({ pitch: targetPitch, duration: 320, essential: true });
    }
  }, [mapReady, is3d, settings.pitch, areaActive]);

  useEffect(() => {
    const timer = window.setInterval(() => setPickupClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    ensurePickupLayers(map);
    setPickupData(map, pickupFeatureCollection(readPickupHistory(), new Date()));
    setPickupVisibility(map, settings.showPickups && !areaActive);
  }, [mapReady, settings.showPickups, areaActive, pickupClock]);

  useEffect(() => {
    if (!searchOpen) return;
    const frame = window.requestAnimationFrame(() => destinationInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [searchOpen]);

  useEffect(() => {
    if (!activeRoute) return;
    const timer = window.setInterval(() => setRouteClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [activeRoute]);

  const evaluateAverageSpeedZone = useCallback((point: Point) => {
    if (!settingsRef.current.showAverageSpeedZones) {
      avgZoneHoldRef.current = null;
      setAverageSpeedZone(null);
      return;
    }
    const detected = activeAverageSpeedZoneNearPoint(averageZoneDataRef.current, point, currentRoadRef.current, 38);
    const now = Date.now();
    if (detected) {
      avgZoneHoldRef.current = { zone: detected, until: now + 7_500 };
      setAverageSpeedZone(detected);
      return;
    }
    const held = avgZoneHoldRef.current;
    if (held && now < held.until) {
      const sameRoad = !currentRoadRef.current || !held.zone.roadName || matchesRoadOfTravel(currentRoadRef.current, { roadName: held.zone.roadName });
      if (sameRoad) {
        setAverageSpeedZone(held.zone);
        return;
      }
    }
    avgZoneHoldRef.current = null;
    setAverageSpeedZone(null);
  }, []);

  useEffect(() => {
    if (!mapNode.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: mapNode.current,
      style: styleJsonUrl(),
      transformRequest: (url) => ({ url: mapResourceUrl(url, window.location.origin, import.meta.env.DEV) }),
      center: [DEFAULT_START.longitude, DEFAULT_START.latitude],
      zoom: DEFAULT_START.zoom,
      pitch: settingsRef.current.default3d ? settingsRef.current.pitch : 0,
      bearing: -12,
      attributionControl: { compact: true },
      maxPitch: 65,
      touchPitch: true,
      dragPan: true,
      dragRotate: true,
      pitchWithRotate: true,
      scrollZoom: true,
      touchZoomRotate: true,
      doubleClickZoom: true,
      keyboard: true,
    });
    mapRef.current = map;
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(mapNode.current);
    const initialResizeFrame = window.requestAnimationFrame(() => map.resize());
    collapseAttributionControl(map);
    let safetyPending = false;
    let lastSafetyCentre: Point | null = null;
    let lastSafetyTime = 0;
    let visibleSafety: SafetyFeatureCollection | null = null;
    let safetyRetryTimer: number | null = null;
    let routedZones: SafetyFeatureCollection = { type: "FeatureCollection", features: [] };
    let routedZoneIds: ReadonlySet<string> = new Set();
    let allZonesRouted = false;
    const publishAverageSpeedZones = () => {
      let zones = routedZones;
      // Until a zone has been routed, show a quick approximation from the loaded map tiles.
      if (!allZonesRouted) {
        try {
          if (map.isStyleLoaded() && map.getSource("openmaptiles")) {
            const tileNameFeatures = map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation_name" });
            const tileRoadFeatures = map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation" });
            const tileZones = extractTileAverageSpeedZones([...tileNameFeatures, ...tileRoadFeatures], routedZoneIds);
            if (tileZones.features.length > 0) zones = mergeSafetyData(routedZones, tileZones);
          }
        } catch { /* ignore tile query errors before style ready */ }
      }
      averageZoneDataRef.current = zones;
      setAverageSpeedZoneData(map, zones);
      if (latestFixRef.current) evaluateAverageSpeedZone(latestFixRef.current);
    };
    const zoneLoader = new AbortController();
    const startAverageSpeedZones = () => {
      void loadAverageSpeedZones((data, status) => {
        routedZones = data;
        routedZoneIds = status.resolved;
        allZonesRouted = status.pending.size === 0 && status.failed.size === 0;
        if (map.isStyleLoaded()) publishAverageSpeedZones();
      }, undefined, zoneLoader.signal).catch(() => { /* keep whatever is cached */ });
    };
    const showSafety = (data: SafetyFeatureCollection) => {
      const merged = data;
      publishAverageSpeedZones();
      visibleSafety = merged;
      safetyDataRef.current = merged;
      setSafetyData(map, merged);
      if (latestFixRef.current) {
        setSpeedLimitMph(speedLimitNearPoint(merged, latestFixRef.current));
        evaluateAverageSpeedZone(latestFixRef.current);
      }
    };
    const scheduleSafetyRefresh = (delayMs = 0) => {
      if (safetyRetryTimer !== null) window.clearTimeout(safetyRetryTimer);
      safetyRetryTimer = window.setTimeout(() => {
        safetyRetryTimer = null;
        void refreshSafety();
      }, delayMs);
    };
    scheduleSafetyRefreshRef.current = scheduleSafetyRefresh;
    const refreshSafety = async () => {
      if ( map.isStyleLoaded() ) {
        showSafety(visibleSafety ?? { type: "FeatureCollection", features: [] });
      }
      if (!navigator.onLine || map.getZoom() < 10.5) return;
      if (safetyPending) {
        scheduleSafetyRefresh(500);
        return;
      }
      if (!map.isStyleLoaded()) {
        scheduleSafetyRefresh(180);
        return;
      }
      const centre = map.getCenter();
      const point = { latitude: centre.lat, longitude: centre.lng };
      const nearbyCached = readCachedSafetyFeatures(point);
      const withinThrottle = lastSafetyCentre !== null && distanceKm(point, lastSafetyCentre) < 0.8 && Date.now() - lastSafetyTime < 120_000;
      if (withinThrottle) return;
      if (nearbyCached && !visibleSafety) showSafety(nearbyCached);
      safetyPending = true;
      lastSafetyCentre = point;
      lastSafetyCentreRef.current = point;
      lastSafetyTime = Date.now();
      try {
        const showPartialSafety = (partial: SafetyFeatureCollection, replacedKinds: Set<string>) => {
          const retainedFeatures: SafetyFeatureCollection = {
            type: "FeatureCollection",
            features: (visibleSafety ?? nearbyCached)?.features.filter((feature) => !replacedKinds.has(feature.properties.kind)) ?? [],
          };
          showSafety(mergeSafetyData(retainedFeatures, partial));
        };
        const completeSafety = await fetchSafetyFeatures(
          point,
          2_400,
          (trafficSignals) => showPartialSafety(trafficSignals, new Set(["traffic_signal"])),
          (restrictions) => showPartialSafety(restrictions, new Set(["restricted", "restriction_entrance"])),
          (roadRules) => showPartialSafety(roadRules, new Set(roadRules.features.map((feature) => feature.properties.kind))),
          (amenities) => showPartialSafety(amenities, new Set(amenities.features.map((feature) => feature.properties.kind))),
          (closures) => showPartialSafety(closures, new Set(["road_closure"])),
        );
        showSafety(mergeSafetyData(nearbyCached, completeSafety));
      } catch { /* Keep the last cached OSM safety overlay when the service is unavailable. */ }
      finally { safetyPending = false; }
    };
    map.on("load", () => {
      collapseAttributionControl(map);
      ensureRouteLayers(map, ROUTE_THEME_COLORS[settingsRef.current.mapInterface][settingsRef.current.darkMode ? "night" : "day"]);
      ensureTrafficLayer(map, settingsRef.current.trafficSensitivity);
      setTrafficVisibility(map, false);
      ensureSafetyLayers(map);
      applySafetyLayerVisibility(map, settingsRef.current);
      ensureSmartRoadNameLayer(map);
      ensureOfferPlaceLayer(map);
      map.setPitch(is3dRef.current ? settingsRef.current.pitch : 0);
      const initialCentre = map.getCenter();
      const cachedSafety = readCachedSafetyFeatures({ latitude: initialCentre.lat, longitude: initialCentre.lng });
      if (cachedSafety) showSafety(cachedSafety);
      startAverageSpeedZones();
      reapplyMapTheme();
      refreshStreetLabels(true);
      setMapReady(true);
      setMapMessage(null);
      scheduleSafetyRefresh(0);
    });
    const refreshSafetyWhenSettled = () => scheduleSafetyRefresh(0);
    const onMapIdle = () => { reapplyMapTheme(); refreshStreetLabels(true); refreshSafetyWhenSettled(); };
    const onMoveEnd = () => { refreshStreetLabels(true); void refreshSafety(); };
    const onSourceData = (event: maplibregl.MapSourceDataEvent) => {
      if (event.sourceId === "openmaptiles" && event.isSourceLoaded) refreshStreetLabels(false);
    };
    map.on("style.load", () => { styleEpochRef.current += 1; ensureSmartRoadNameLayer(map); ensureOfferPlaceLayer(map); reapplyMapTheme(); refreshStreetLabels(true); });
    map.on("idle", onMapIdle);
    map.on("sourcedata", onSourceData);
    map.on("pitchend", (event) => {
      if (!event.originalEvent) return;
      const currentPitch = Math.round(map.getPitch());
      if (currentPitch < 10) {
        is3dRef.current = false;
        setIs3d(false);
      } else {
        const clampedPitch = Math.max(35, Math.min(65, currentPitch));
        is3dRef.current = true;
        setIs3d(true);
        settingsRef.current = { ...settingsRef.current, pitch: clampedPitch, default3d: true };
        setSettings((prev) => ({ ...prev, pitch: clampedPitch, default3d: true }));
      }
    });
    map.on("error", (event) => {
      if (!navigator.onLine) setMapMessage("Offline map data is missing here. Reconnect and save this area first.");
      else if (event.error) setMapMessage(`Map resource failed: ${event.error.message}`);
    });
    const canvasContainer = map.getCanvasContainer();
    const manualInput = () => {
      map.stop();
      changeFollow(false);
      scheduleAutoRecenter();
    };
    canvasContainer.addEventListener("pointerdown", manualInput, { passive: true });
    canvasContainer.addEventListener("wheel", manualInput, { passive: true });
    canvasContainer.addEventListener("dblclick", manualInput, { passive: true });
    canvasContainer.addEventListener("keydown", manualInput);
    map.on("move", () => {
      const now = performance.now();
      if (now - lastViewUpdateRef.current >= 180) {
        lastViewUpdateRef.current = now;
        setViewBearing(map.getBearing());
      }
      const vehicle = vehicleElementRef.current;
      const latestFix = latestFixRef.current;
      if (vehicle && latestFix) {
        positionVehicleMarker(map, vehicle, latestFix, followRef.current);
      }
      refreshStreetLabels(false);
    });
    map.on("moveend", onMoveEnd);
    return () => {
      resizeObserver.disconnect();
      window.cancelAnimationFrame(initialResizeFrame);
      canvasContainer.removeEventListener("pointerdown", manualInput);
      canvasContainer.removeEventListener("wheel", manualInput);
      canvasContainer.removeEventListener("dblclick", manualInput);
      canvasContainer.removeEventListener("keydown", manualInput);
      map.off("moveend", onMoveEnd);
      map.off("idle", onMapIdle);
      map.off("sourcedata", onSourceData);
      scheduleSafetyRefreshRef.current = null;
      zoneLoader.abort();
      if (safetyRetryTimer !== null) window.clearTimeout(safetyRetryTimer);
      map.remove();
      mapRef.current = null;
    };
  }, [changeFollow, scheduleAutoRecenter, reapplyMapTheme, refreshStreetLabels, evaluateAverageSpeedZone]);

  useEffect(() => () => {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    if (roadQueryTimerRef.current !== null) window.clearTimeout(roadQueryTimerRef.current);
    if (autoRecenterTimerRef.current !== null) window.clearTimeout(autoRecenterTimerRef.current);
    abortPackRef.current?.abort();
    destinationSearchAbortRef.current?.abort();
    routeAbortRef.current?.abort();
    destinationMarkerRef.current?.remove();
    if (pickupNoticeTimerRef.current !== null) window.clearTimeout(pickupNoticeTimerRef.current);
  }, []);

  const resolveRoadAndLocality = useCallback((map: maplibregl.Map, point: Point) => {
    if (!map.isStyleLoaded()) return;
    const namedRoad = nearestNamedRoad(map, point);
    if (namedRoad) {
      currentRoadRef.current = namedRoad;
      setCurrentRoad(namedRoad);
    } else {
      const screenPoint = map.project([point.longitude, point.latitude]);
      const availableLayers = ROAD_LAYERS.filter((id) => Boolean(map.getLayer(id)));
      const feature = map.queryRenderedFeatures([[screenPoint.x - 18, screenPoint.y - 18], [screenPoint.x + 18, screenPoint.y + 18]], { layers: availableLayers })[0];
      const renderedRoad = feature ? roadFeatureLabel(feature) : null;
      if (renderedRoad) {
        currentRoadRef.current = renderedRoad;
        setCurrentRoad(renderedRoad);
      }
    }
    const locality = nearestLocality(map, point);
    if (locality) setCurrentLocality(locality);
  }, []);

  const renderFixOnMap = useCallback((nextFix: VehicleFix) => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const vehicle = vehicleElementRef.current;
    if (vehicle) {
      positionVehicleMarker(map, vehicle, nextFix, followRef.current);
    }
    if (followRef.current) {
      map.stop();
      map.easeTo({
        center: [nextFix.longitude, nextFix.latitude],
        offset: vehicleScreenOffset(map),
        bearing: nextFix.bearing,
        pitch: is3dRef.current ? settingsRef.current.pitch : 0,
        zoom: followZoomTarget(settingsRef.current, nextFix.speedMph, manualZoomRef.current, map.getZoom()),
        duration: 360,
        essential: true,
      });
    }
    if (roadQueryTimerRef.current !== null) return;
    roadQueryTimerRef.current = window.setTimeout(() => {
      roadQueryTimerRef.current = null;
      const pointerFix = latestFixRef.current ?? nextFix;
      setSpeedLimitMph(speedLimitNearPoint(safetyDataRef.current, pointerFix));
      resolveRoadAndLocality(map, pointerFix);
      evaluateAverageSpeedZone(pointerFix);
      if (lastSafetyCentreRef.current === null || distanceKm(pointerFix, lastSafetyCentreRef.current) >= 0.8) {
        scheduleSafetyRefreshRef.current?.(250);
      }
    }, 90);
  }, [resolveRoadAndLocality, evaluateAverageSpeedZone]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    const resolveFromCentre = () => {
      if (latestFixRef.current) return;
      const centre = map.getCenter();
      resolveRoadAndLocality(map, { latitude: centre.lat, longitude: centre.lng });
    };
    map.on("idle", resolveFromCentre);
    map.on("moveend", resolveFromCentre);
    return () => {
      map.off("idle", resolveFromCentre);
      map.off("moveend", resolveFromCentre);
    };
  }, [mapReady, resolveRoadAndLocality]);

  const applyPosition = useCallback((position: GeolocationPosition) => {
    const coords = position.coords;
    if (!acceptsPositionUpdate(position.timestamp, lastPositionTimestampRef.current)) return;
    lastPositionTimestampRef.current = position.timestamp;
    if (coords.accuracy > (latestFixRef.current === null ? 2500 : MAX_ACCEPTED_ACCURACY_METRES)) {
      if (latestFixRef.current === null) setMapMessage("Acquiring GPS signal…");
      return;
    }
    const lastSmoothing = smoothedRef.current;
    if (lastSmoothing.lat !== null && lastSmoothing.lon !== null && !plausibleGpsStep(
      { latitude: lastSmoothing.lat, longitude: lastSmoothing.lon },
      { latitude: coords.latitude, longitude: coords.longitude },
      performance.now() - lastGoodFixAtRef.current,
    )) return;
    lastGoodFixAtRef.current = performance.now();
    const speedMps = Math.max(0, coords.speed ?? 0);
    const smoothing = smoothedRef.current;
    smoothing.lat = smooth(smoothing.lat, coords.latitude, 0.38);
    smoothing.lon = smooth(smoothing.lon, coords.longitude, 0.38);
    smoothing.speed = smooth(smoothing.speed, toMph(speedMps), 0.24);
    const reliableGpsBearing = coords.heading !== null && speedMps >= 2.2 ? coords.heading : null;
    const lowSpeedBearing = speedMps >= 0.8 ? deviceHeadingRef.current : null;
    const targetBearing = reliableGpsBearing ?? lowSpeedBearing ?? smoothing.bearing ?? 0;
    smoothing.bearing = smoothBearing(smoothing.bearing, targetBearing, 0.3);
    const nextFix: VehicleFix = {
      latitude: smoothing.lat,
      longitude: smoothing.lon,
      accuracy: coords.accuracy,
      speedMph: smoothing.speed,
      bearing: smoothing.bearing,
    };
    latestFixRef.current = nextFix;
    setFix(nextFix);
    if (ridePlanRef.current.current) {
      const step = rideOnPosition(ridePlanRef.current, nextFix);
      if (step.action) { setRidePlan(step.plan); rideActionRef.current(step.action); }
    }
    locationActiveRef.current = true;
    setLocationState("active");
    setMapMessage(null);
    try {
      localStorage.setItem(STORAGE_KEYS.locationGranted, "1");
    } catch { /* ignore storage quota errors */ }
  }, []);

  useEffect(() => {
    if (mapReady && fix) renderFixOnMap(fix);
  }, [fix, mapReady, renderFixOnMap]);

  useEffect(() => {
    const active = cameraAlertRef.current;
    if (!fix) {
      if (active) {
        cameraAlertRef.current = null;
        setCameraAlert(null);
      }
      return;
    }
    const data = safetyDataRef.current;
    if (!data || fix.speedMph < 6 || !settingsRef.current.showSpeedCameras) {
      if (active) {
        cameraAlertRef.current = null;
        setCameraAlert(null);
      }
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    let nearestCamera: { id: string; distanceKm: number; averageSpeed: boolean } | null = null;
    const currentRoadName = currentRoadRef.current;
    for (const feature of data.features) {
      if (feature.properties.kind !== "speed_camera" || feature.geometry.type !== "Point") continue;
      const coordinates = feature.geometry.coordinates as [number, number];
      const cameraPoint = { latitude: coordinates[1], longitude: coordinates[0] };
      const distanceKmToCamera = distanceKm(fix, cameraPoint);
      if (distanceKmToCamera < 0.022 || distanceKmToCamera > 0.5) continue;
      const bearingToCamera = bearingBetween(fix, cameraPoint);
      if (Math.abs(headingDifference(bearingToCamera, fix.bearing)) > 38) continue;
      const enforcementDirection = feature.properties.direction;
      if (enforcementDirection !== undefined && Math.abs(headingDifference(enforcementDirection, fix.bearing)) > 90) continue;
      if (currentRoadName) {
        const cameraRoad = nearestNamedRoad(map, cameraPoint);
        if (cameraRoad && cameraRoad !== currentRoadName) continue;
      }
      if (!nearestCamera || distanceKmToCamera < nearestCamera.distanceKm) {
        nearestCamera = {
          id: String(feature.id),
          distanceKm: distanceKmToCamera,
          averageSpeed: feature.properties.label === "Average speed",
        };
      }
    }
    if (nearestCamera) {
      const distanceM = Math.round(nearestCamera.distanceKm * 1000 / 10) * 10;
      if (!active || active.id !== nearestCamera.id) {
        cameraAlertRef.current = { id: nearestCamera.id, since: Date.now(), distanceM, averageSpeed: nearestCamera.averageSpeed };
        setCameraAlert(cameraAlertRef.current);
      } else if (active.distanceM !== distanceM || active.averageSpeed !== nearestCamera.averageSpeed) {
        const updated = { ...active, distanceM, averageSpeed: nearestCamera.averageSpeed };
        cameraAlertRef.current = updated;
        setCameraAlert(updated);
      }
    } else if (active && Date.now() - active.since >= 2_600) {
      cameraAlertRef.current = null;
      setCameraAlert(null);
    }
  }, [fix]);

  const startLocation = useCallback(async (silent = false) => {
    if (!navigator.geolocation) {
      setLocationState("unavailable");
      return;
    }
    if (!silent && !locationActiveRef.current) {
      const previouslyGranted = (() => {
        try { return localStorage.getItem(STORAGE_KEYS.locationGranted) === "1"; } catch { return false; }
      })();
      setLocationState(previouslyGranted ? "active" : "requesting");
    }
    locationFailedRef.current = false;
    if (!silent) {
      setMapMessage(null);
      changeFollow(true);
    }
    if (typeof DeviceOrientationEvent !== "undefined" && !orientationBoundRef.current) {
      const orientationType = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
      if (!silent && orientationType.requestPermission) {
        try { await orientationType.requestPermission(); } catch { /* GPS bearing remains available while moving. */ }
      }
      bindCompassHeading((heading) => { deviceHeadingRef.current = heading; });
      orientationBoundRef.current = true;
    }
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    const locationError = (error: GeolocationPositionError) => {
      if (error.code === error.PERMISSION_DENIED) {
        locationActiveRef.current = false;
        try { localStorage.removeItem(STORAGE_KEYS.locationGranted); } catch { /* ignore */ }
        setLocationState("denied");
        setMapMessage("Location is blocked for this site. Allow it from the address-bar site controls, then try again.");
        changeFollow(false);
        return;
      }
      if (latestFixRef.current !== null) return;
      if (locationFailedRef.current) return;
      locationFailedRef.current = true;
      if (!silent) {
        setMapMessage("GPS is taking a while to lock on. Keep moving or sit near a window — the map keeps trying automatically.");
      }
    };
    navigator.geolocation.getCurrentPosition(applyPosition, locationError, {
      enableHighAccuracy: false,
      maximumAge: 4_000,
      timeout: 12_000,
    });
    watchRef.current = navigator.geolocation.watchPosition(
      applyPosition,
      locationError,
      { enableHighAccuracy: true, maximumAge: 1_000, timeout: 25_000 },
    );
  }, [applyPosition, changeFollow]);

  const recenter = useCallback(() => {
    recenterToLatestFix();
  }, [recenterToLatestFix]);

  const refreshLocation = useCallback(async () => {
    lastPositionTimestampRef.current = 0;
    lastGoodFixAtRef.current = performance.now();
    smoothedRef.current = { lat: null, lon: null, speed: null, bearing: null };
    await startLocation(false);
    if (latestFixRef.current && mapRef.current) {
      recenterToLatestFix();
    }
  }, [startLocation, recenterToLatestFix]);

  // Automatic initial GPS start + self-healing GPS watchdog (Uber / Tesla auto-refresh behavior)
  useEffect(() => {
    if (!mapReady) return;
    if (settings.autoRefreshLocation && locationState === "idle") {
      changeFollow(true);
      void startLocation(false);
    }
  }, [mapReady, settings.autoRefreshLocation, locationState, startLocation, changeFollow]);

  useEffect(() => {
    if (!settings.autoRefreshLocation) return;
    const checkAndHealGps = () => {
      if (document.visibilityState === "hidden") return;
      if (locationState === "denied" || locationState === "unavailable") return;
      const elapsedSinceFix = performance.now() - lastGoodFixAtRef.current;
      if (lastGoodFixAtRef.current === 0 || elapsedSinceFix >= GPS_STALE_WATCHDOG_MS) {
        lastPositionTimestampRef.current = 0;
        void startLocation(true);
      }
      if (!followRef.current && autoRecenterTimerRef.current === null && latestFixRef.current && !getAreaViewActive() && openPostcodeGroupRef.current === null && !offerActiveRef.current) {
        scheduleAutoRecenter();
      }
    };
    const interval = window.setInterval(checkAndHealGps, 6_000);
    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        lastPositionTimestampRef.current = 0;
        void startLocation(true);
        if (latestFixRef.current && !getAreaViewActive() && openPostcodeGroupRef.current === null) {
          recenterToLatestFix();
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
    };
  }, [settings.autoRefreshLocation, locationState, startLocation, recenterToLatestFix, scheduleAutoRecenter]);

  const toggle3d = () => {
    const next = !is3d;
    is3dRef.current = next;
    setIs3d(next);
    updateSettings({ default3d: next });
    const map = mapRef.current;
    if (map) {
      map.stop();
      map.easeTo({ pitch: next ? settings.pitch : 0, duration: 280, essential: true });
    }
  };

  const adjustZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    const nextZoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), map.getZoom() + delta));
    manualZoomRef.current = nextZoom;
    map.stop();
    const latestFix = latestFixRef.current;
    if (followRef.current && latestFix) {
      map.easeTo({
        center: [latestFix.longitude, latestFix.latitude],
        offset: vehicleScreenOffset(map),
        bearing: latestFix.bearing,
        pitch: is3dRef.current ? settingsRef.current.pitch : 0,
        zoom: nextZoom,
        duration: 180,
        essential: true,
      });
    } else {
      map.easeTo({ zoom: nextZoom, duration: 180, essential: true });
      scheduleAutoRecenter();
    }
  };

  const recordPickup = () => {
    const latest = latestFixRef.current;
    if (!latest) return;
    recordPickupAt(latest, new Date());
    setPickupClock(Date.now());
    setPickupNotice("PICKUP RECORDED");
    if (pickupNoticeTimerRef.current !== null) window.clearTimeout(pickupNoticeTimerRef.current);
    pickupNoticeTimerRef.current = window.setTimeout(() => {
      pickupNoticeTimerRef.current = null;
      setPickupNotice(null);
    }, 1_800);
  };

  const runDestinationSearch = async (queryValue: string) => {
    const query = queryValue.trim();
    if (query.length < 2) {
      setDestinationSearchError("Enter at least two characters.");
      return;
    }
    if (!navigator.onLine) {
      setDestinationSearchError("Destination search needs an internet connection.");
      return;
    }
    destinationSearchAbortRef.current?.abort();
    const controller = new AbortController();
    destinationSearchAbortRef.current = controller;
    let searchTimedOut = false;
    const searchTimeout = window.setTimeout(() => {
      searchTimedOut = true;
      controller.abort();
    }, 10_000);
    setDestinationSearching(true);
    setDestinationSearchAttempted(true);
    setDestinationSearchError(null);
    try {
      const mapCentre = mapRef.current?.getCenter();
      const focus = latestFixRef.current ?? { latitude: mapCentre?.lat ?? 52.49, longitude: mapCentre?.lng ?? -1.89 };
      const { searchDestinations } = await import("./lib/geocoding");
      setDestinationResults(await searchDestinations(query, focus, controller.signal));
    } catch (error) {
      if (destinationSearchAbortRef.current === controller) {
        if (searchTimedOut) setDestinationSearchError("Search took too long. Please try again.");
        else if ((error as Error).name !== "AbortError") setDestinationSearchError("Search is temporarily unavailable. Please try again.");
      }
    } finally {
      window.clearTimeout(searchTimeout);
      if (destinationSearchAbortRef.current === controller) setDestinationSearching(false);
    }
  };

  const submitDestinationSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runDestinationSearch(destinationQuery);
  };

  const rememberDestination = (destination: Destination) => {
    setRecentDestinations((current) => {
      const next = [destination, ...current.filter((item) => item.id !== destination.id)].slice(0, 10);
      localStorage.setItem(STORAGE_KEYS.destinationHistory, JSON.stringify(next));
      return next;
    });
  };

  const forgetDestination = (destinationId: string) => {
    setRecentDestinations((current) => {
      const next = current.filter((destination) => destination.id !== destinationId);
      localStorage.setItem(STORAGE_KEYS.destinationHistory, JSON.stringify(next));
      return next;
    });
  };

  const saveFavourite = (key: keyof DestinationFavourites, destination: Destination) => {
    setDestinationFavourites((current) => {
      const next = { ...current, [key]: destination };
      localStorage.setItem(STORAGE_KEYS.destinationFavourites, JSON.stringify(next));
      return next;
    });
    setMapMessage(key === "home" ? `Home saved (${destination.name}).` : `${destination.name} saved as Hagley Road.`);
  };

  const endRoute = () => {
    if (ridePlanRef.current.current || ridePlanRef.current.queue.length) setRidePlan({ ...EMPTY_RIDE_PLAN });
    routeAbortRef.current?.abort();
    routeAbortRef.current = null;
    reroutingRef.current = false;
    rerouteCooldownUntilRef.current = 0;
    deviatedSinceRef.current = 0;
    setRouteLoading(false);
    setActiveRoute(null);
    setRouteOptions(null);
    routeOptionsRef.current = null;
    setRouteDetailsOpen(false);
    const map = mapRef.current;
    if (map) setRouteData(map, null);
    destinationMarkerRef.current?.remove();
    destinationMarkerRef.current = null;
  };

  const selectDestination = async (destination: Destination) => {
    // Choosing somewhere else ends the ride plan.
    if (ridePlanRef.current.current && !isPlanStop(ridePlanRef.current, destination.id)) setRidePlan({ ...EMPTY_RIDE_PLAN });
    const origin = latestFixRef.current;
    if (!origin) {
      setDestinationSearchError("Start live position before calculating a route.");
      return;
    }
    if (!navigator.onLine) {
      setDestinationSearchError("Route calculation needs an internet connection.");
      return;
    }
    routeAbortRef.current?.abort();
    const controller = new AbortController();
    routeAbortRef.current = controller;
    reroutingRef.current = false;
    rerouteCooldownUntilRef.current = 0;
    deviatedSinceRef.current = 0;
    setRouteLoading(true);
    setDestinationSearchError(null);
    setMapMessage("Calculating route…");
    let routeTimedOut = false;
    const routeTimeout = window.setTimeout(() => {
      routeTimedOut = true;
      controller.abort();
    }, ROUTE_TIMEOUT_MS);
    try {
      const { calculateRouteOptions } = await import("./lib/route-graph");
      const { options, fallback } = await calculateRouteOptions(origin, destination, controller.signal);
      if (routeAbortRef.current !== controller) return;
      routeOptionsRef.current = options;
      setRouteOptions(options);
      const selectedOption = options.find((option) => option.profile === settingsRef.current.routeProfile) ?? options[0];
      if (!selectedOption) throw new Error("No suitable route was found.");
      const route = selectedOption.route;
      const map = mapRef.current;
      if (!map) throw new Error("The map is not available.");
      await waitForMapStyle(map, controller.signal);
      ensureRouteLayers(map, ROUTE_THEME_COLORS[settingsRef.current.mapInterface][settingsRef.current.darkMode ? "night" : "day"]);
      setRouteData(map, route);
      destinationMarkerRef.current?.remove();
      const pinColor = settingsRef.current.mapInterface === "google"
        ? "#ea4335"
        : settingsRef.current.mapInterface === "uber"
          ? (settingsRef.current.darkMode ? "#276ef1" : "#000000")
          : "#d9413b";
      const rideNow = ridePlanRef.current.current;
      const ridePin = rideNow?.pickup.id === destination.id
        ? rideRoutePin("A", rideNow.destination ? () => rideActionRef.current(rideStep(pickedUp)) : undefined)
        : destination.id.endsWith(RIDE_DESTINATION_SUFFIX) ? rideRoutePin("B") : null;
      destinationMarkerRef.current = new maplibregl.Marker(ridePin ? { element: ridePin } : { color: pinColor })
        .setLngLat([destination.longitude, destination.latitude])
        .addTo(map);
      setActiveRoute({ ...route, destination });
      setRouteClock(Date.now());
      setRouteDetailsOpen(false);
      rememberDestination(destination);
      setDestinationQuery(destination.name);
      setDestinationResults([]);
      setDestinationSearchAttempted(false);
      setSearchOpen(false);
      setMapMessage(null);
      if (fallback) {
        setMapMessage("Main-road route unavailable — showing the fastest route.");
        window.setTimeout(() => setMapMessage(null), 4_000);
      }
      manualZoomRef.current = null;
      changeFollow(true);
      map.stop();
      map.easeTo({
        center: [origin.longitude, origin.latitude],
        offset: vehicleScreenOffset(map),
        bearing: origin.bearing,
        pitch: is3dRef.current ? settingsRef.current.pitch : 0,
        zoom: settingsRef.current.autoZoom ? dynamicZoom(origin.speedMph) : Math.max(map.getZoom(), 14),
        duration: 650,
        essential: true,
      });
    } catch (error) {
      if (routeTimedOut) {
        setDestinationSearchError("Route calculation took too long. Please try again.");
        setMapMessage(null);
      } else if ((error as Error).name !== "AbortError") {
        setDestinationSearchError((error as Error).message || "A route could not be calculated. Please try again.");
        setMapMessage(null);
      }
    } finally {
      window.clearTimeout(routeTimeout);
      if (routeAbortRef.current === controller) setRouteLoading(false);
    }
  };

  const rerouteToDestination = useCallback(async (origin: VehicleFix, destination: Destination) => {
    if (reroutingRef.current) return;
    reroutingRef.current = true;
    routeAbortRef.current?.abort();
    const controller = new AbortController();
    routeAbortRef.current = controller;
    setMapMessage("Recalculating route…");
    let routeTimedOut = false;
    const routeTimeout = window.setTimeout(() => {
      routeTimedOut = true;
      controller.abort();
    }, ROUTE_TIMEOUT_MS);
    try {
      const { calculateRouteOptions } = await import("./lib/route-graph");
      const { options, fallback } = await calculateRouteOptions(origin, destination, controller.signal);
      if (routeAbortRef.current !== controller) return;
      routeOptionsRef.current = options;
      setRouteOptions(options);
      const selectedOption = options.find((option) => option.profile === settingsRef.current.routeProfile) ?? options[0];
      if (!selectedOption) return;
      const map = mapRef.current;
      if (!map) return;
      await waitForMapStyle(map, controller.signal);
      setRouteData(map, selectedOption.route);
      setActiveRoute({ ...selectedOption.route, destination });
      setRouteClock(Date.now());
      setMapMessage(fallback ? "Route updated using the fastest available roads." : "Route updated to your current road.");
      window.setTimeout(() => setMapMessage(null), 3_000);
    } catch (error) {
      if (!routeTimedOut && (error as Error).name !== "AbortError") {
        setMapMessage("Could not recalculate the route. Keep following the map to your destination.");
        window.setTimeout(() => setMapMessage(null), 4_000);
      }
    } finally {
      window.clearTimeout(routeTimeout);
      reroutingRef.current = false;
    }
  }, []);

  const chooseRouteOption = useCallback((profile: RouteProfile) => {
    const option = routeOptionsRef.current?.find((candidate) => candidate.profile === profile);
    if (!option || !activeRoute) return;
    settingsRef.current.routeProfile = profile;
    updateSettings({ routeProfile: profile });
    const map = mapRef.current;
    if (!map) return;
    setRouteData(map, option.route);
    setActiveRoute({ ...option.route, destination: activeRoute.destination });
    setRouteClock(Date.now());
    setMapMessage(null);
    const coordinates = option.route.geometry.coordinates;
    if (coordinates.length > 1) {
      let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
      for (const point of coordinates) {
        const [lon, lat] = point;
        if (lon < minLon) minLon = lon;
        if (lat < minLat) minLat = lat;
        if (lon > maxLon) maxLon = lon;
        if (lat > maxLat) maxLat = lat;
      }
      manualZoomRef.current = null;
      changeFollow(false);
      map.stop();
      map.fitBounds([[minLon, minLat], [maxLon, maxLat]], {
        padding: { top: 70, bottom: 140, left: 70, right: 70 },
        bearing: 0,
        pitch: is3dRef.current ? settingsRef.current.pitch : 0,
        duration: 0,
        essential: true,
      });
      scheduleAutoRecenter();
    }
  }, [activeRoute, updateSettings, changeFollow, scheduleAutoRecenter]);

  useEffect(() => {
    if (!mapReady || !activeRoute || !fix || fix.speedMph < 8) return;
    if (Date.now() < rerouteCooldownUntilRef.current) return;
    const metres = distanceFromRouteMetres(activeRoute, fix);
    const now = Date.now();
    if (metres > 70) {
      if (deviatedSinceRef.current === 0) {
        deviatedSinceRef.current = now;
      } else if (now - deviatedSinceRef.current >= 3_500) {
        deviatedSinceRef.current = 0;
        rerouteCooldownUntilRef.current = now + 20_000;
        void rerouteToDestination(fix, activeRoute.destination);
      }
    } else {
      deviatedSinceRef.current = 0;
    }
  }, [fix, activeRoute, mapReady, rerouteToDestination]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (!openPostcodeGroup) {
      setPostcodeOverlay(map, null);
      return;
    }
    ensurePostcodeLayers(map);
    setPostcodeOverlay(map, openPostcodeGroup);
    if (map.isStyleLoaded()) {
      manualZoomRef.current = null;
      changeFollow(false);
      map.stop();
      map.fitBounds(postcodeGroupBounds(openPostcodeGroup, latestFixRef.current ?? undefined), {
        padding: 34,
        bearing: 0,
        pitch: 0,
        duration: 0,
        essential: true,
      });
    }
  }, [openPostcodeGroup, mapReady, changeFollow]);

  const chooseQuickDestination = (key: keyof DestinationFavourites) => {
    const destination = destinationFavourites[key];
    if (destination) {
      void selectDestination(destination);
      return;
    }
    if (key === "hagleyRoad") {
      const query = "Hagley Road, Birmingham";
      setDestinationQuery(query);
      void runDestinationSearch(query);
    } else {
      setDestinationSearchError("Search for your home address, then use Save Home beside the result.");
    }
  };

  const saveOfflineArea = async () => {
    const map = mapRef.current;
    if (!map) {
      setPackError("Wait for the map to finish loading, then try again.");
      return;
    }
    if (!online) {
      setPackError("Connect to the internet once to download this offline area.");
      return;
    }
    setPackError(null);
    setPackProgress({ done: 0, total: 0 });
    const controller = new AbortController();
    abortPackRef.current = controller;
    try {
      const centre = mapCentre(map);
      const { downloadOfflinePack } = await import("./lib/offline");
      const pack = await downloadOfflinePack(
        { latitude: centre.latitude, longitude: centre.longitude },
        packRadius,
        (done, total) => setPackProgress({ done, total }),
        controller.signal,
      );
      localStorage.setItem(STORAGE_KEYS.offlinePack, JSON.stringify(pack));
      setOfflinePack(pack);
    } catch (error) {
      if ((error as Error).name !== "AbortError") setPackError((error as Error).message);
    } finally {
      setPackProgress(null);
      abortPackRef.current = null;
    }
  };

  const removeOfflineArea = async () => {
    const { clearOfflinePack } = await import("./lib/offline");
    await clearOfflinePack();
    localStorage.removeItem(STORAGE_KEYS.offlinePack);
    setOfflinePack(null);
  };

  const routeJourney = activeRoute && fix ? liveRouteProgress(activeRoute, fix, routeClock) : null;
  const currentSpeedMph = Math.round(fix?.speedMph ?? 0);
  const effectiveZoneLimit = averageSpeedZone?.speedLimit ?? speedLimitMph;
  const inAverageZoneDisplay = settings.showAverageSpeedZones && (averageSpeedZone !== null || Boolean(cameraAlert?.averageSpeed));
  const zoneOverspeed = inAverageZoneDisplay && effectiveZoneLimit !== null && currentSpeedMph > effectiveZoneLimit + 2;
  const trafficCutoffs = trafficSensitivityThresholds(settings.trafficSensitivity);

  const cameraDistanceLabel = (metres: number) => {
    const feet = metres / 0.3048;
    return feet < 1_000 ? `${Math.max(10, Math.round(feet / 10) * 10)} ft` : `${(metres / 1609.344).toFixed(1)} mi`;
  };

  const showOffer = useCallback((id: string, pinned = false) => {
    if (autoRecenterTimerRef.current !== null) {
      window.clearTimeout(autoRecenterTimerRef.current);
      autoRecenterTimerRef.current = null;
    }
    offerActiveRef.current = true;
    changeFollow(false);
    setOfferPinned(pinned);
    setShownOfferId(id);
  }, [changeFollow]);

  const hideOffer = useCallback(() => {
    offerActiveRef.current = false;
    setShownOfferId(null);
    setOfferPinned(false);
    if (latestFixRef.current) recenterToLatestFix();
  }, [recenterToLatestFix]);

  /** Applies a ride-plan step (pickedUp, droppedOff, …) and returns its action. */
  const rideStep = (step: (plan: RidePlan) => { plan: RidePlan; action: RideAction | null }) => {
    const result = step(ridePlanRef.current);
    setRidePlan(result.plan);
    return result.action;
  };

  const flashMessage = (text: string, ms = 4_000) => {
    setMapMessage(text);
    window.setTimeout(() => setMapMessage((current) => (current === text ? null : current)), ms);
  };

  rideActionRef.current = (action) => {
    if (!action) return;
    if (action.type === "toA") {
      // The route panel highlights, and rerouting follows, the saved profile, so rides switch it to Avoid lanes.
      settingsRef.current.routeProfile = "avoid-lanes";
      updateSettings({ routeProfile: "avoid-lanes" });
      void selectDestination(action.stops.pickup);
    } else if (action.type === "toB") {
      void selectDestination(action.destination).then(() => flashMessage("At A: now heading to B."));
    } else {
      flashMessage("Ride finished.");
    }
  };

  // Beta: Navigate to A on the ride view starts that ride now.
  const navigateToPickup = (stops: RideStops) => {
    hideOffer();
    rideActionRef.current(rideStep((plan) => startRideNow(plan, stops)));
  };

  // Beta: the phone saw a ride accepted. Start it, or queue it behind the ride under way.
  const [acceptNote, setAcceptNote] = useState<string | null>(null);
  const latestAcceptedAt = latestOffer?.acceptedAt ?? null;
  useEffect(() => {
    if (!IS_BETA || !latestOffer || !latestAcceptedAt) return;
    if (!acceptIsFresh(latestOffer.id, latestAcceptedAt)) return;
    markAcceptHandled(latestOffer.id);
    const offer = latestOffer;
    const controller = new AbortController();
    void offerRideStops(offer, controller.signal).then((stops) => {
      if (!stops || controller.signal.aborted) return;
      const result = acceptRide(ridePlanRef.current, stops, offer.duringTrip ?? false);
      setRidePlan(result.plan);
      if (result.action) {
        hideOffer();
        rideActionRef.current(result.action);
        setAcceptNote("Accepted: navigating to A");
      } else {
        flashMessage("Accepted: queued after this drop-off.");
      }
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestOffer?.id, latestAcceptedAt]);
  // An accepted reservation or multi-stop ride keeps a warning on the map until it is tapped.
  const [acceptedWarning, setAcceptedWarning] = useState<string | null>(null);
  const dismissedWarningRef = useRef<string | null>(null);
  const latestWarning = latestOffer ? badges(latestOffer).join(" + ") : "";
  useEffect(() => {
    if (!latestOffer || !latestAcceptedAt || !latestWarning || dismissedWarningRef.current === latestOffer.id) return;
    if (Date.now() - Date.parse(latestAcceptedAt) > 10 * 60_000) return;
    setAcceptedWarning(latestWarning);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestOffer?.id, latestAcceptedAt, latestWarning]);
  useEffect(() => {
    if (!acceptNote) return;
    const timer = window.setTimeout(() => setAcceptNote(null), 8_000);
    return () => window.clearTimeout(timer);
  }, [acceptNote]);

  // A new offer (new id) takes over the map; fill-in updates to the same offer just refresh it.
  const latestOfferId = latestOffer?.id ?? null;
  // Warm-up so the first job isn't slower than the rest: open the postcode and routing connections now
  // and every 4 minutes while the page is open, and save the zoomed-out map tiles around the car once.
  const offerTilesPrefetchedRef = useRef(false);
  useEffect(() => {
    if (!mapReady) return;
    const warm = () => { if (document.visibilityState === "visible") warmOfferServices(); };
    warm();
    const timer = window.setInterval(warm, 4 * 60_000);
    return () => window.clearInterval(timer);
  }, [mapReady]);
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !fix || offerTilesPrefetchedRef.current) return;
    offerTilesPrefetchedRef.current = true;
    const { longitude, latitude } = fix;
    window.setTimeout(() => { void prefetchOfferTiles(map, longitude, latitude); }, 8000);
  }, [mapReady, fix]);
  const latestOfferIsNewRef = useRef(latestOfferIsNew);
  latestOfferIsNewRef.current = latestOfferIsNew;
  useEffect(() => {
    if (latestOfferId && mapReady && latestOfferIsNewRef.current) showOffer(latestOfferId);
  }, [latestOfferId, latestOfferIsNew, mapReady, showOffer]);

  // Clean screen: while a ride is on the map only the Ride details button shows; pressing it again brings the normal map back.
  const cleanScreen = settings.cleanScreen && shownOfferId !== null && !settingsOpen;

  const shellInterfaceClass = settings.mapInterface === "classic"
    ? (settings.darkMode ? "iface-classic classic-dark dark" : "iface-classic classic")
    : `iface-${settings.mapInterface}${settings.darkMode ? " dark" : ""}`;

  return (
    <main className={`drive-shell ${shellInterfaceClass}${dashboard ? " uber-active" : ""}${cleanScreen ? " clean-screen" : ""}`}>
      <div ref={mapNode} className="map-surface" aria-label="Live Map Engine road map" />
      {settings.postcodeWatermark && <PostcodeWatermark latitude={fix?.latitude ?? null} longitude={fix?.longitude ?? null} hidden={Boolean(latestOffer && shownOfferId === latestOffer.id)} />}
      <div ref={vehicleElementRef} className="vehicle-map-marker" aria-label="Vehicle position" hidden={!fix} />
      {mapReady && mapRef.current && latestOffer && shownOfferId === latestOffer.id && (
        <OfferOnMap map={mapRef.current} offer={latestOffer} displaySeconds={offerPinned ? null : settings.offerDisplaySeconds} onHide={hideOffer} showPostcodes={settings.offerPinPostcodes} compact={settings.cleanScreen} car={fix ? { latitude: fix.latitude, longitude: fix.longitude } : null} avoidLanes={IS_BETA} goodRatePence={settings.goodRatePence} onNavigate={IS_BETA ? navigateToPickup : undefined} />
      )}
      <MapHeader
        darkMode={settings.darkMode}
        settingsOpen={settingsOpen}
        trafficState={traffic.state}
        trafficTitle={traffic.title}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleDarkMode={() => updateSettings({ darkMode: !settings.darkMode })}
        onOpenDashboard={() => setDashboardOpenTrigger(c => c + 1)}
        onRefreshLocation={refreshLocation}
      />

      <MapLegend open={legendOpen} onClose={() => setLegendOpen(false)} darkMode={settings.darkMode} />

      {activeRoute && routeDetailsOpen && (
        <section className="active-route-panel" aria-label="Active route" aria-live="polite">
          <button className="route-panel-close" type="button" onClick={() => setRouteDetailsOpen(false)} aria-label="Hide route details">×</button>
          <strong>{activeRoute.destination.name.toUpperCase()} · {formatMiles(routeJourney?.remainingMiles ?? activeRoute.distanceMiles)} mi · {routeJourney?.remainingMinutes ?? activeRoute.durationMinutes} min</strong>
          {activeRoute.instruction && (
            <div className="route-instruction">
              <b aria-hidden="true">{activeRoute.instruction.arrow}</b>
              <span>{activeRoute.instruction.road}</span>
              <small>{formatMiles(activeRoute.instruction.distanceMiles)} mi</small>
            </div>
          )}
          <button type="button" onClick={endRoute}>END ROUTE</button>
        </section>
      )}

      {!activeRoute && (
        <DestinationSearch
          inputRef={destinationInputRef}
          open={searchOpen}
          query={destinationQuery}
          searching={destinationSearching}
          routeLoading={routeLoading}
          searchAttempted={destinationSearchAttempted}
          error={destinationSearchError}
          results={destinationResults}
          recent={recentDestinations}
          favourites={destinationFavourites}
          onOpen={() => setSearchOpen(true)}
          onClose={() => { destinationSearchAbortRef.current?.abort(); setDestinationSearching(false); setSearchOpen(false); }}
          onQueryChange={(query) => { setDestinationQuery(query); setDestinationSearchAttempted(false); setDestinationSearchError(null); }}
          onSubmit={submitDestinationSearch}
          routeProfile={settings.routeProfile}
          onQuickDestination={chooseQuickDestination}
          onSelect={(destination) => void selectDestination(destination)}
          onForget={forgetDestination}
          onSave={saveFavourite}
          onRouteProfile={(profile) => { settingsRef.current.routeProfile = profile; updateSettings({ routeProfile: profile }); }}
        />
      )}

      <CompassStrip bearing={viewBearing} />

      {inAverageZoneDisplay && (
        <div
          className={`average-speed-zone-banner${zoneOverspeed ? " overspeed" : ""}`}
          data-color={settings.averageSpeedZoneColor}
          role="status"
          aria-live="polite"
        >
          <span className="avg-zone-badge" aria-hidden="true">AVG</span>
          <div className="avg-zone-copy">
            <strong>IN AVERAGE SPEED ZONE</strong>
            <span>{averageSpeedZone?.roadName ?? currentRoad ?? "Enforced speed corridor"}</span>
          </div>
          {effectiveZoneLimit !== null && (
            <span className="avg-zone-limit" aria-label={`Zone speed limit ${effectiveZoneLimit} mph`}>
              {effectiveZoneLimit}
              <small>MPH</small>
            </span>
          )}
          {fix && (
            <span className="avg-zone-current-speed" aria-label={`Current speed ${currentSpeedMph} mph`}>
              <b>{currentSpeedMph}</b>
              <small>NOW</small>
            </span>
          )}
        </div>
      )}

      {cameraAlert && (
        <div className="camera-alert" role="alert" key={cameraAlert.id}>
          <span className="camera-alert-icon" aria-hidden="true">◉</span>
          <strong>{cameraAlert.averageSpeed ? "Average Speed Camera" : "Speed Camera Ahead"}</strong>
          <span className="camera-alert-distance">{cameraDistanceLabel(cameraAlert.distanceM)}</span>
        </div>
      )}

      {mapMessage && <div className="map-alert" role="status">{mapMessage}</div>}
      {acceptedWarning && (
        <button type="button" className="accepted-warning" role="alert" onClick={() => { dismissedWarningRef.current = latestOffer?.id ?? null; setAcceptedWarning(null); }}>
          <span>⚠ {acceptedWarning}</span>
          <small>Ride accepted · tap to clear</small>
        </button>
      )}
      {IS_BETA && acceptNote && (
        <div className="ride-accept-note" role="status">
          <span>{acceptNote}</span>
          <button type="button" onClick={() => { setAcceptNote(null); endRoute(); }}>Cancel</button>
        </div>
      )}
      {IS_BETA && ridePlan.queue.length > 0 && (
        <button
          type="button"
          className="ride-next-chip"
          onClick={() => { const next = ridePlan.queue[0]; rideActionRef.current(rideStep((plan) => startRideNow(plan, next))); }}
          title="Start the next ride now"
        >
          Next: {ridePlan.queue[0].pickup.name}{ridePlan.queue.length > 1 ? ` (+${ridePlan.queue.length - 1})` : ""} ▸
        </button>
      )}

      {pickupNotice && <div className="pickup-notice" role="status">{pickupNotice}</div>}

      {dashboard && <V3UberOverlay openTrigger={dashboardOpenTrigger} dashboard={dashboard} preview={preview} onSaveTodayEarnings={onSaveTodayEarnings} onSaveMileage={onSaveMileage} onSavePlan={onSavePlan} onLoadHistory={onLoadHistory} onChangeDate={onChangeDate} onSignOut={onSignOut} onStartShift={onStartShift} onEndShift={onEndShift} onUpdateShift={onUpdateShift} onDeleteShift={onDeleteShift} transition={transition} darkMode={settings.darkMode} onToggleDarkMode={() => updateSettings({ darkMode: !settings.darkMode })} />}

      {<PostcodeLookup openGroup={openPostcodeGroup} onChangeGroup={setOpenPostcodeGroup} />}

      <div className="zoom-controls" aria-label="Map zoom and tilt controls">
        {latestOffer && (
          <button
            className={`offer-last-job${settings.cleanScreen ? " ride-details" : ""}`}
            aria-pressed={shownOfferId !== null}
            onClick={() => (shownOfferId ? hideOffer() : showOffer(latestOffer.id, true))}
            aria-label={shownOfferId ? "Hide the ride and show the map" : "Show the last ride"}
            title={shownOfferId ? "Back to the map" : "Last ride"}
          >
            {settings.cleanScreen ? "Ride details" : "JOB"}
          </button>
        )}
        <button onClick={() => adjustZoom(1)} aria-label="Zoom in">+</button>
        <button onClick={() => adjustZoom(-1)} aria-label="Zoom out">-</button>
        <button
          className={`tilt-button${is3d ? " active" : ""}`}
          aria-pressed={is3d}
          onClick={toggle3d}
          aria-label={is3d ? "Switch to 2D flat view" : "Switch to 3D tilted view"}
          title={is3d ? "3D tilt active — tap for 2D" : "2D flat view — tap for 3D tilt"}
        >
          {is3d ? "3D" : "2D"}
        </button>
        <a className="drivermap-button" href="drivermap.html" aria-label="Open DriverMap postcode screensaver" title="DriverMap">M</a>
        <button className="area-button" aria-pressed={areaActive} onClick={() => { const m = mapRef.current; if (!m) return; manualZoomRef.current = toggleAreaView(m, latestFixRef.current ?? mapCentre(m), 10); }} aria-label="Show towns and cities within 10 miles"><svg className="icon-expand" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/></svg><svg className="icon-collapse" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg></button>
      </div>

      {fix && !follow && (
        <section className="drive-controls" aria-label="Driving controls">
          <button className="recenter-button" onClick={recenter}><span className="target-icon" />Re-centre</button>
        </section>
      )}

      {(locationState === "denied" || locationState === "unavailable" || (!settings.autoRefreshLocation && locationState !== "active")) && (
        <section className="permission-card">
          <span className="eyebrow">OFFLINE-READY ROAD MAP</span>
          <h1>Your road, at a glance.</h1>
          <p>{locationState === "denied" ? "Location was not allowed. Enable it in browser settings to follow the vehicle." : locationState === "unavailable" ? "A GPS fix is temporarily unavailable. You can still explore the map manually." : "Enable location to follow your position in a smooth, heading-up driving view."}</p>
          <button onClick={() => void startLocation(false)}>{locationState === "requesting" ? "Waiting for GPS…" : "Start live position"}</button>
          <small>GPS stays on this device. Map packs only download when you ask.</small>
        </section>
      )}

      {(locationState === "active" || (settings.autoRefreshLocation && locationState === "requesting")) && (
        <section className={`location-card ${activeRoute ? "with-route" : ""}`} aria-label={activeRoute ? "Current road and live journey progress" : "Current road and locality"} aria-live="polite">
          {activeRoute && <button className="route-details-toggle" type="button" onClick={() => setRouteDetailsOpen((current) => !current)} aria-expanded={routeDetailsOpen}>{routeDetailsOpen ? "HIDE" : "ROUTE"}</button>}
          <strong>{currentRoad ?? "Locating current road…"}</strong>
          <small>{currentLocality ?? "Finding locality…"}</small>
          {traffic.roadTraffic && traffic.delayPercent !== null && (traffic.state === "live" || traffic.state === "stale") && (
            <div className={`traffic-road-status ${traffic.roadTraffic.roadClosure ? "closed" : traffic.delayPercent >= trafficCutoffs.severeDelayPercent ? "severe" : traffic.delayPercent >= trafficCutoffs.heavyDelayPercent ? "heavy" : traffic.delayPercent >= trafficCutoffs.minDelayPercent ? "delay" : "clear"}`} aria-label={traffic.title}>
              <span>TRAFFIC</span>
              <b>{traffic.roadTraffic.roadClosure ? "ROAD CLOSED" : traffic.delayPercent < trafficCutoffs.minDelayPercent ? "CLEAR" : `${traffic.delayPercent}% SLOWER`}</b>
              <em>{Math.round(traffic.roadTraffic.currentSpeed)} / {Math.round(traffic.roadTraffic.freeFlowSpeed)} mph</em>
            </div>
          )}
          {activeRoute && (
            <div className="journey-destination" title={`${activeRoute.destination.name}${activeRoute.destination.context ? `, ${activeRoute.destination.context}` : ""}`}>
              <b>TO</b><span>{activeRoute.destination.name}{activeRoute.destination.context ? `, ${activeRoute.destination.context}` : ""}</span>
              {ridePlan.current?.destination && ridePlan.phase === "toA" && ridePlan.current.pickup.id === activeRoute.destination.id && (
                <button type="button" className="ride-on-to-b" onClick={() => rideActionRef.current(rideStep(pickedUp))} aria-label="Picked up: route on to B">A → B</button>
              )}
            </div>
          )}
          {activeRoute && (activeRoute.finalMinorRoadMiles ?? 0) > 0.05 && (
            <p className="country-lane-note">Country lane required for final {formatMiles(activeRoute.finalMinorRoadMiles ?? 0)} mi</p>
          )}
          {activeRoute && (activeRoute.finalMinorRoadMiles ?? 0) <= 0.05 && (activeRoute.minorRoadMiles ?? 0) > 0.05 && (
            <p className="country-lane-note">Includes {(activeRoute.minorRoadMiles ?? 0).toFixed(1)} mi of country lanes</p>
          )}
          {routeOptions && (
            <div className="route-options" role="group" aria-label="Route alternatives">
              {routeOptions.map((option) => {
                const selected = routeOptions.length === 1 || settings.routeProfile === option.profile;
                return (
                  <button key={option.profile} type="button" disabled={routeLoading} className={selected ? "selected" : ""} aria-pressed={selected} onClick={() => chooseRouteOption(option.profile)}>
                    <b>{ROUTE_PROFILE_LABELS[option.profile]}</b>
                    <span>{option.route.durationMinutes} min · {option.route.distanceMiles.toFixed(1)} mi</span>
                    {(option.route.finalMinorRoadMiles ?? 0) > 0.05 && <small>country lanes</small>}
                  </button>
                );
              })}
            </div>
          )}
          {routeJourney && (
            <div className="journey-live-stats">
              <div><b>ARRIVE</b><em>{routeJourney.arrivalTime}</em></div>
              <div><b>DISTANCE</b><em>{formatMiles(routeJourney.remainingMiles)} mi</em></div>
              <div><b>REMAINING</b><em>{routeJourney.remainingMinutes} min</em></div>
            </div>
          )}
        </section>
      )}

      {settingsOpen && (
        <SettingsPanel
          settings={settings}
          offlinePack={offlinePack}
          packRadius={packRadius}
          packProgress={packProgress}
          packError={packError}
          trafficConfigured={traffic.configured === true}
          installPrompt={installPrompt}
          onClose={() => setSettingsOpen(false)}
          onRemoveOfflineArea={() => void removeOfflineArea()}
          onSetPackRadius={setPackRadius}
          onCancelDownload={() => abortPackRef.current?.abort()}
          onSaveOfflineArea={() => void saveOfflineArea()}
          onToggle={(key, value) => updateSettings({ [key]: value })}
          onBatchSettings={updateSettings}
          onDefault3d={(value) => { updateSettings({ default3d: value }); is3dRef.current = value; setIs3d(value); }}
          onAutoZoom={(value) => { if (value) manualZoomRef.current = null; updateSettings({ autoZoom: value }); }}
          onPostcodeWatermark={(value) => updateSettings({ postcodeWatermark: value })}
          onLiveTraffic={(value) => {
            traffic.reset(value);
            updateSettings({ liveTraffic: value });
          }}
          onPitch={(pitch) => {
            is3dRef.current = true;
            setIs3d(true);
            updateSettings({ pitch, default3d: true });
          }}
          onInstall={() => { void (async () => { if (!installPrompt) return; await installPrompt.prompt(); await installPrompt.userChoice; setInstallPrompt(null); })(); }}
          onShowLegend={() => setLegendOpen(true)}
        />
      )}
    </main>
  );
}
