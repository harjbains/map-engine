import { BUILD_CHANNEL, channelUrl, MAP_INTERFACES, type AverageSpeedZoneColor, type InstallPromptEvent, type OfflinePack, type SafetyOverlayToggleKey, type Settings } from "./config";
import { AVERAGE_SPEED_ZONE_PALETTES } from "./safety-layers";
import { streetNameDensityLabel } from "./street-label-engine";

type ToggleableSettingKey =
  | SafetyOverlayToggleKey
  | "darkMode"
  | "autoRefreshLocation"
  | "showSpeed"
  | "showBuildings"
  | "showLandmarks"
  | "showPickups";

type SettingsPanelProps = {
  settings: Settings;
  offlinePack: OfflinePack | null;
  packRadius: number;
  packProgress: { done: number; total: number } | null;
  packError: string | null;
  trafficConfigured: boolean;
  installPrompt: InstallPromptEvent | null;
  onClose: () => void;
  onRemoveOfflineArea: () => void;
  onSetPackRadius: (radius: number) => void;
  onCancelDownload: () => void;
  onSaveOfflineArea: () => void;
  onToggle: (key: ToggleableSettingKey, value: boolean) => void;
  onBatchSettings: (patch: Partial<Settings>) => void;
  onDefault3d: (value: boolean) => void;
  onAutoZoom: (value: boolean) => void;
  onLiveTraffic: (value: boolean) => void;
  onPostcodeWatermark: (value: boolean) => void;
  onPitch: (pitch: number) => void;
  onInstall: () => void;
  onShowLegend?: () => void;
};

const ESSENTIAL_OVERLAYS: Record<SafetyOverlayToggleKey, boolean> = {
  showTrafficSignals: true,
  showSpeedCameras: true,
  showAverageSpeedZones: true,
  showRoadClosures: true,
  showRoadworks: true,
  showBusLanes: true,
  showSpeedBumps: false,
  showOneWayArrows: false,
  showRailCrossings: false,
  showTurnRestrictions: false,
  showNoEntry: false,
  showDimensionLimits: false,
  showAccessZones: false,
  showRoadSpeedLimits: false,
  showDriverAmenities: false,
};

const ALL_OVERLAYS_ON: Record<SafetyOverlayToggleKey, boolean> = {
  showTrafficSignals: true,
  showSpeedCameras: true,
  showAverageSpeedZones: true,
  showRoadClosures: true,
  showRoadworks: true,
  showBusLanes: true,
  showSpeedBumps: true,
  showOneWayArrows: true,
  showRailCrossings: true,
  showTurnRestrictions: true,
  showNoEntry: true,
  showDimensionLimits: true,
  showAccessZones: true,
  showRoadSpeedLimits: true,
  showDriverAmenities: true,
};

const ZONE_COLOR_KEYS: AverageSpeedZoneColor[] = ["magenta", "amber", "cyan", "lime"];

export function SettingsPanel({ settings, offlinePack, packRadius, packProgress, packError, trafficConfigured, installPrompt, onClose, onRemoveOfflineArea, onSetPackRadius, onCancelDownload, onSaveOfflineArea, onToggle, onBatchSettings, onDefault3d, onAutoZoom, onLiveTraffic, onPostcodeWatermark, onPitch, onInstall, onShowLegend }: SettingsPanelProps) {
  const progressPercent = packProgress?.total ? Math.round(packProgress.done / packProgress.total * 100) : 0;
  const isEssentialsPreset = (Object.keys(ESSENTIAL_OVERLAYS) as SafetyOverlayToggleKey[]).every((key) => settings[key] === ESSENTIAL_OVERLAYS[key]);
  const isAllOnPreset = (Object.keys(ALL_OVERLAYS_ON) as SafetyOverlayToggleKey[]).every((key) => settings[key] === true);

  return (
    <>
      <button className="settings-scrim" aria-label="Close settings" onClick={onClose} />
      <aside className="settings-panel" aria-label="Map settings">
        <div className="settings-heading"><div><span>MAP ENGINE</span><h2>Settings</h2></div><button onClick={onClose} aria-label="Close settings">×</button></div>
        <div className="settings-scroll">
          <section className="settings-group map-interface-group">
            <div className="group-title-row">
              <div>
                <h3>Map interface</h3>
                <p>Switch map colours, typography, and driving interface style.</p>
              </div>
            </div>
            <div className="map-interface-options" role="radiogroup" aria-label="Map interface style">
              {MAP_INTERFACES.map((option) => {
                const selected = settings.mapInterface === option.id;
                const swatch = settings.darkMode ? option.swatches.night : option.swatches.day;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`map-interface-card map-interface-card-${option.id}${selected ? " selected" : ""}`}
                    onClick={() => onBatchSettings({ mapInterface: option.id })}
                  >
                    <span className="map-interface-preview" style={{ background: swatch.land }} aria-hidden="true">
                      <i className="preview-water" style={{ background: swatch.water }} />
                      <i className="preview-road" style={{ background: swatch.road }} />
                      <i className="preview-route" style={{ background: swatch.accent }} />
                    </span>
                    <strong>{option.label}</strong>
                    <span>{option.subtitle}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="settings-group">
            <div className="group-title-row">
              <div>
                <h3>Map objects &amp; overlays</h3>
                <p>Switch off extra road symbols to keep the map uncluttered.</p>
              </div>
            </div>
            <div className="radius-options" style={{ marginBottom: "10px" }}>
              <button type="button" className={isEssentialsPreset ? "selected" : ""} onClick={() => onBatchSettings(ESSENTIAL_OVERLAYS)}>
                <strong>Essentials only</strong>
                <span>Lights, cameras &amp; closures</span>
              </button>
              <button type="button" className={isAllOnPreset ? "selected" : ""} onClick={() => onBatchSettings(ALL_OVERLAYS_ON)}>
                <strong>Show all</strong>
                <span>Every sign &amp; hazard</span>
              </button>
            </div>
            <Toggle label="Traffic lights" checked={settings.showTrafficSignals} onChange={(value) => onToggle("showTrafficSignals", value)} />
            <Toggle label="Speed cameras" checked={settings.showSpeedCameras} onChange={(value) => onToggle("showSpeedCameras", value)} />
            <Toggle label="Average speed check zones" checked={settings.showAverageSpeedZones} onChange={(value) => onToggle("showAverageSpeedZones", value)} />
            {settings.showAverageSpeedZones && (
              <div className="avg-zone-color-picker" role="group" aria-label="Average speed zone road colour">
                <span>Average speed road colour</span>
                <div className="avg-zone-color-options">
                  {ZONE_COLOR_KEYS.map((colorKey) => {
                    const palette = AVERAGE_SPEED_ZONE_PALETTES[colorKey];
                    const selected = settings.averageSpeedZoneColor === colorKey;
                    return (
                      <button
                        key={colorKey}
                        type="button"
                        className={selected ? "selected" : ""}
                        aria-pressed={selected}
                        onClick={() => onBatchSettings({ averageSpeedZoneColor: colorKey })}
                      >
                        <i className="avg-color-swatch" style={{ background: palette.swatch, borderColor: palette.casing }} aria-hidden="true" />
                        <b>{palette.label}</b>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <Toggle label="Road closures" checked={settings.showRoadClosures} onChange={(value) => onToggle("showRoadClosures", value)} />
            <Toggle label="Roadworks" checked={settings.showRoadworks} onChange={(value) => onToggle("showRoadworks", value)} />
            <Toggle label="Bus lanes &amp; bus gates" checked={settings.showBusLanes} onChange={(value) => onToggle("showBusLanes", value)} />
            <Toggle label="Speed humps" checked={settings.showSpeedBumps} onChange={(value) => onToggle("showSpeedBumps", value)} />
            <Toggle label="One-way streets" checked={settings.showOneWayArrows} onChange={(value) => onToggle("showOneWayArrows", value)} />
            <Toggle label="Tram &amp; rail crossings" checked={settings.showRailCrossings} onChange={(value) => onToggle("showRailCrossings", value)} />
            <Toggle label="Turn Only / No Turn" checked={settings.showTurnRestrictions} onChange={(value) => onToggle("showTurnRestrictions", value)} />
            <Toggle label="No Entry signs" checked={settings.showNoEntry} onChange={(value) => onToggle("showNoEntry", value)} />
            <Toggle label="Height, width &amp; weight limits" checked={settings.showDimensionLimits} onChange={(value) => onToggle("showDimensionLimits", value)} />
            <Toggle label="Pedestrian &amp; access zones" checked={settings.showAccessZones} onChange={(value) => onToggle("showAccessZones", value)} />
            <Toggle label="Road speed limit labels" checked={settings.showRoadSpeedLimits} onChange={(value) => onToggle("showRoadSpeedLimits", value)} />
            <Toggle label="Parking, EV chargers &amp; CAZ" checked={settings.showDriverAmenities} onChange={(value) => onToggle("showDriverAmenities", value)} />
            {onShowLegend && (
              <button className="secondary-wide" style={{ marginTop: "12px" }} onClick={() => { onClose(); onShowLegend(); }}>
                View map legend &amp; symbols
              </button>
            )}
          </section>

          <section className="settings-group">
            <h3>Live offers</h3>
            <label className="range-setting">
              <span>Show each offer on the map for <b>{Math.round(settings.offerDisplaySeconds)} s</b></span>
              <input
                type="range"
                min="5"
                max="60"
                step="5"
                value={settings.offerDisplaySeconds}
                onChange={(event) => onBatchSettings({ offerDisplaySeconds: Number(event.target.value) })}
              />
            </label>
            <label className="range-setting">
              <span>Good ride from <b>£{(settings.goodRatePence / 100).toFixed(2)} per mile</b></span>
              <input
                type="range"
                min="50"
                max="200"
                step="5"
                value={settings.goodRatePence}
                onChange={(event) => onBatchSettings({ goodRatePence: Number(event.target.value) })}
              />
            </label>
            <p className="settings-note">Per mile is the fare divided by the whole trip, pickup included. At or above this it shows green, below it dark red.</p>
            <Toggle label="Today's total and £ per hour if accepted" checked={settings.offerDayTotals} onChange={(value) => onBatchSettings({ offerDayTotals: value })} />
            <Toggle label="Postcodes beside A and B" checked={settings.offerPinPostcodes} onChange={(value) => onBatchSettings({ offerPinPostcodes: value })} />
            <Toggle label="Clean screen (Ride details button only)" checked={settings.cleanScreen} onChange={(value) => onBatchSettings({ cleanScreen: value })} />
            <p className="settings-note">While a ride is on the map, every other button hides. Press Ride details again to go back to the normal map.</p>
            <p className="settings-note">Offers from UberIntel zoom the map out to show pickup (A), destination (B) and the route, then the map returns to following you. The Last job button shows the latest offer again.</p>
          </section>

          <section className="settings-group">
            <h3>Driving view</h3>
            <Toggle label="Auto-refresh &amp; auto-centre GPS" checked={settings.autoRefreshLocation} onChange={(value) => onToggle("autoRefreshLocation", value)} />
            <Toggle label="Night map mode" checked={settings.darkMode} onChange={(value) => onToggle("darkMode", value)} />
            <Toggle label="Default 3D view" checked={settings.default3d} onChange={onDefault3d} />
            <label className="range-setting">
              <span>3D pitch <b>{Math.round(settings.pitch)}°</b></span>
              <input
                type="range"
                min="35"
                max="65"
                step="5"
                value={settings.pitch}
                onChange={(event) => onPitch(Number(event.target.value))}
              />
            </label>
            <Toggle label="Automatic zoom" checked={settings.autoZoom} onChange={onAutoZoom} />
            <Toggle label="Show GPS speed" checked={settings.showSpeed} onChange={(value) => onToggle("showSpeed", value)} />
            <Toggle label="Show 3D buildings" checked={settings.showBuildings} onChange={(value) => onToggle("showBuildings", value)} />
            <label className="range-setting">
              <span>Street name density <b>{Math.round(settings.streetNameDensity)}% · {streetNameDensityLabel(settings.streetNameDensity)}</b></span>
              <input
                type="range"
                min="0"
                max="100"
                step="5"
                value={settings.streetNameDensity}
                onChange={(event) => onBatchSettings({ streetNameDensity: Number(event.target.value) })}
              />
            </label>
            <p className="settings-note">Lower values hide minor side-street clutter while keeping junctions along the road you are travelling on visible. Each street name appears once in view and repositions automatically if it moves off screen.</p>
            <Toggle label="Show landmarks ahead" checked={settings.showLandmarks} onChange={(value) => onToggle("showLandmarks", value)} />
            <Toggle label="Show recorded pickups" checked={settings.showPickups} onChange={(value) => onToggle("showPickups", value)} />
            <Toggle label="Postcode watermark" checked={settings.postcodeWatermark} onChange={onPostcodeWatermark} />
            <Toggle label="Live traffic congestion" checked={settings.liveTraffic} onChange={onLiveTraffic} />
            {settings.liveTraffic && trafficConfigured && (
              <>
                <div className="traffic-legend" aria-label="Live traffic colour key">
                  <span><i className="delay" />Delay</span>
                  <span><i className="heavy" />Heavy</span>
                  <span><i className="severe" />Severe</span>
                  <span><i className="incident" />Incident</span>
                </div>
                <label className="range-setting">
                  <span>Traffic density sensitivity <b>{Math.round(settings.trafficSensitivity)}%</b></span>
                  <input
                    type="range"
                    min="15"
                    max="100"
                    step="5"
                    value={settings.trafficSensitivity}
                    onChange={(event) => onBatchSettings({ trafficSensitivity: Number(event.target.value) })}
                  />
                </label>
                <p className="settings-note">Lower sensitivity (20–45%) hides minor slowdowns so only real queues show up; higher sensitivity (70–100%) highlights lighter delays.</p>
              </>
            )}
            {settings.liveTraffic && !trafficConfigured && <p className="settings-note traffic-setup-note">Live traffic is ready for a TomTom connection. Add the traffic service key to activate it.</p>}
            <p className="settings-note">Choose how routes are calculated when picking a destination — Fast, Short, or Avoid narrow lanes. Routes are still allowed to finish on any road at the start or destination, and if a route cannot be calculated the fastest route is used instead.</p>
          </section>

          <section className="settings-group offline-group">
            <div className="group-title-row"><div><h3>Offline map download</h3><p>Pan the map to the area you need, then download it over Wi-Fi.</p></div><span className={`status-dot ${offlinePack ? "saved" : ""}`} /></div>
            {offlinePack && <div className="pack-summary"><strong>{offlinePack.radiusKm} km local area saved</strong><span>{offlinePack.tiles.toLocaleString()} map tiles · downloaded {new Date(offlinePack.downloadedAt).toLocaleDateString("en-GB")}</span><button className="text-button danger" onClick={onRemoveOfflineArea}>Remove saved map</button></div>}
            <div className="radius-options">
              <button className={packRadius === 5 ? "selected" : ""} onClick={() => onSetPackRadius(5)} disabled={Boolean(packProgress)}><strong>5 km</strong><span>Town area · faster</span></button>
              <button className={packRadius === 12 ? "selected" : ""} onClick={() => onSetPackRadius(12)} disabled={Boolean(packProgress)}><strong>12 km</strong><span>Local journeys</span></button>
            </div>
            {packProgress ? <div className="pack-progress"><div><span style={{ width: `${progressPercent}%` }} /></div><p>{packProgress.total ? `${progressPercent}% · ${packProgress.done.toLocaleString()} of ${packProgress.total.toLocaleString()} files` : "Calculating map download…"}</p><button className="text-button" onClick={onCancelDownload}>Cancel download</button></div> : <button className="primary-wide" onClick={onSaveOfflineArea}>{offlinePack ? "Replace with current map area" : "Download current map area"}</button>}
            <p className="download-note">Keep Map Engine open until the download reaches 100%. This saves the base map and fetches Safety Pack data for the selected area. Downloads are stored separately by each browser. For reliable offline reopening, install it from your browser or add it to the tablet home screen while still on Wi-Fi.</p>
            {offlinePack && !offlinePack.safetyIncluded && <p className="setting-error">The base map was saved, but Safety Pack data could not be refreshed. Replace this area again while online.</p>}
            {packError && <p className="setting-error" role="alert">{packError}</p>}
          </section>

          <section className="settings-group">
            <h3>App</h3>
            <div className="channel-switch" role="radiogroup" aria-label="App version">
              {(["current", "beta"] as const).map((channel) => (
                <button
                  key={channel}
                  type="button"
                  role="radio"
                  aria-checked={BUILD_CHANNEL === channel}
                  className={BUILD_CHANNEL === channel ? "selected" : ""}
                  onClick={() => { if (BUILD_CHANNEL !== channel) window.location.href = channelUrl(channel); }}
                >
                  <strong>{channel === "current" ? "Current" : "Beta"}</strong>
                  <span>{channel === "current" ? "The everyday version" : "New features first (Avoid lanes)"}</span>
                </button>
              ))}
            </div>
            {installPrompt && <button className="secondary-wide" onClick={onInstall}>Install Map Engine</button>}
            <p className="settings-note">Install from your browser for an app-like tablet experience. GPS follow continues offline inside a saved area.</p>
          </section>
        </div>
        <footer>OpenFreeMap · OpenMapTiles · OpenStreetMap · Traffic © TomTom</footer>
      </aside>
    </>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
          document.getElementById("root")?.scrollTo(0, 0);
          window.scrollTo(0, 0);
        }}
      />
      <i aria-hidden="true" />
    </label>
  );
}
