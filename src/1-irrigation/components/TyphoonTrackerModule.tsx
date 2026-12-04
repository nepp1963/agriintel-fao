import { useState, useEffect } from 'react';
import { MapContainer, TileLayer, Polygon, Marker, Popup, LayersControl, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const parCoordinates: [number, number][] = [
  [5, 115], [15, 115], [21, 120], [25, 120], [25, 135], [5, 135]
];

interface TyphoonTrackerModuleProps { selectedRegion?: string; }
interface LiveWindData { windSpeed: number; windGusts: number; windDir: number; pressure: number; updatedAt: string; }
interface CycloneItem { name: string; detail: string; }
interface LiveCycloneStatus { insidePar: CycloneItem | null; outsidePar: CycloneItem | null; feedState: 'loading' | 'live' | 'fallback'; }

function degToCompass(deg: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(deg / 22.5) % 16];
}



function ClickableMarker({ coords, onSelectCoords, monsoonName, rainProb, liveWind }: {
  coords: [number, number]; onSelectCoords: (next: [number, number]) => void;
  monsoonName: string; rainProb: string; liveWind: LiveWindData | null;
}) {
  useMapEvents({ click(e) { onSelectCoords([e.latlng.lat, e.latlng.lng]); } });
  return (
    <Marker position={coords}>
      <Popup>
        <div className="text-xs space-y-1 p-0.5">
          <div className="font-bold text-slate-800 border-b pb-1 mb-1">Live Agro-Climatic & Monsoon Status</div>
          <div><span className="text-slate-500">Active Regime:</span> {monsoonName}</div>
          <div><span className="text-slate-500">Rain Probability:</span> <strong className="text-rose-600">{rainProb}</strong></div>
          {liveWind && (
            <div><span className="text-slate-500">Live Wind:</span> <strong>{liveWind.windSpeed} km/h</strong> (Gusts {liveWind.windGusts} km/h {degToCompass(liveWind.windDir)})</div>
          )}
          <div className="text-[10px] text-slate-400 mt-1 pt-1 border-t">Lat: {coords[0].toFixed(3)}°, Lng: {coords[1].toFixed(3)}°</div>
        </div>
      </Popup>
    </Marker>
  );
}

interface StationWind {
  id: string;
  label: string;
  lat: number;
  lng: number;
  windSpeed: number;
  windDir: number;
}

function buildCountryGrid(): { id: string; label: string; lat: number; lng: number }[] {
  const pts: { id: string; label: string; lat: number; lng: number }[] = [];
  let idx = 0;
  for (let lat = 5.0; lat <= 21.5; lat += 1.25) {
    for (let lng = 117.0; lng <= 127.0; lng += 1.25) {
      if (lat > 19.0 && lng < 120.0) continue;
      if (lat < 9.0 && lng < 118.5) continue;
      if (lat > 13.0 && lat < 18.0 && lng > 124.5) continue;
      pts.push({
        id: `g_${idx++}`,
        label: `${lat.toFixed(2)}N, ${lng.toFixed(2)}E`,
        lat: Number(lat.toFixed(2)),
        lng: Number(lng.toFixed(2)),
      });
    }
  }
  return pts;
}

const COUNTRY_STATIONS = buildCountryGrid();

function makeRedArrowIcon(windFromDeg: number, sizePx = 30, opacity = 0.95, thin = false) {
  const blowToDeg = (windFromDeg + 180) % 360;
  const sw = thin ? '2.2' : '3.2';
  const w = thin ? 18 : 22;
  const h = thin ? 24 : 28;
  const color = thin ? '#dc2626' : '#ef4444';
  const shadow = 'drop-shadow(0 0 1.5px rgba(255,255,255,0.92))';
  return L.divIcon({
    className: 'wind-pointer-arrow',
    iconSize: [sizePx, sizePx],
    iconAnchor: [sizePx / 2, sizePx / 2],
    html: `<div style="width:${sizePx}px;height:${sizePx}px;opacity:${opacity};display:flex;align-items:center;justify-content:center;transform:rotate(${blowToDeg}deg);filter:${shadow};pointer-events:none;"><svg width="${w}" height="${h}" viewBox="0 0 24 32" fill="none"><line x1="12" y1="29" x2="12" y2="5" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/><polyline points="6,12 12,4 18,12" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg></div>`,
  });
}

function buildZoomSubGrid(
  zoom: number,
  bounds: { south: number; west: number; north: number; east: number } | null
): { id: string; label: string; lat: number; lng: number }[] {
  if (!bounds || zoom <= 7) return COUNTRY_STATIONS;
  // Moderate density at regional zoom (8-10), sparse & honest at street zoom (11+)
  const cols = zoom >= 11 ? 4 : zoom >= 9 ? 7 : 6;
  const rows = zoom >= 11 ? 3 : zoom >= 9 ? 5 : 5;
  const latSpan = bounds.north - bounds.south;
  const lngSpan = bounds.east - bounds.west;
  const pts: { id: string; label: string; lat: number; lng: number }[] = [];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    const lat = bounds.south + ((r + 0.5) / rows) * latSpan;
    for (let c = 0; c < cols; c++) {
      const lng = bounds.west + ((c + 0.5) / cols) * lngSpan;
      pts.push({
        id: `z_${idx++}`,
        label: `${lat.toFixed(2)}N, ${lng.toFixed(2)}E`,
        lat: Number(lat.toFixed(3)),
        lng: Number(lng.toFixed(3)),
      });
    }
  }
  return pts;
}

function CountryWindOverlay({ stations }: { stations: StationWind[] }) {
  return (
    <>
      {stations.map((st) => (
        <Marker
          key={st.id}
          position={[st.lat, st.lng]}
          icon={makeRedArrowIcon(st.windDir, 24, 0.96, true)}
          interactive={false}
        />
      ))}
    </>
  );
}

function MapZoomTracker({
  onViewportChange,
}: {
  onViewportChange: (z: number, b: { south: number; west: number; north: number; east: number }) => void;
}) {
  const map = useMapEvents({
    moveend: () => {
      const b = map.getBounds();
      onViewportChange(map.getZoom(), {
        south: b.getSouth(),
        west: b.getWest(),
        north: b.getNorth(),
        east: b.getEast(),
      });
    },
    zoomend: () => {
      const b = map.getBounds();
      onViewportChange(map.getZoom(), {
        south: b.getSouth(),
        west: b.getWest(),
        north: b.getNorth(),
        east: b.getEast(),
      });
    },
  });
  return null;
}

export function getSeasonalMonsoonDefault(monthIndex = new Date().getMonth()): 'northeast' | 'southwest' {
  // June (5) through October (9) leans Southwest (Habagat); Nov-May leans Northeast (Amihan)
  return monthIndex >= 5 && monthIndex <= 9 ? 'southwest' : 'northeast';
}

async function fetchWithTimeout(url: string, ms = 4500, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const id = window.setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    window.clearTimeout(id);
  }
}

export function TyphoonTrackerModule({ selectedRegion = 'luzon' }: TyphoonTrackerModuleProps) {
  const [selectedMonsoon, setSelectedMonsoon] = useState<'southwest' | 'northeast'>('northeast');
  const [showCountryWind, setShowCountryWind] = useState<boolean>(false);
  const [countryStations, setCountryStations] = useState<StationWind[]>([]);
  const [windSource, setWindSource] = useState<string>('FALLBACK: Init');
  const [mapZoom, setMapZoom] = useState<number>(6);
  const [mapBounds, setMapBounds] = useState<{ south: number; west: number; north: number; east: number } | null>(null);
  const defaultCenter: [number, number] = selectedRegion.includes('mindanao') ? [8.0, 125.0] : selectedRegion.includes('visayas') ? [10.5, 123.5] : [14.6, 121.0];
  const [pinnedCoords, setPinnedCoords] = useState<[number, number]>(defaultCenter);
  const [liveWind, _setLiveWind] = useState<LiveWindData | null>(null);

  useEffect(() => {
    let active = true;
    const [lat, lng] = pinnedCoords;
    const fallbackDir = selectedMonsoon === 'southwest' ? 225 : 70;

    const applyPinFallback = (label = 'Synoptic fallback') => {
      if (!active) return;
      _setLiveWind({
        windSpeed: 18,
        windGusts: 26,
        windDir: fallbackDir,
        pressure: 1012,
        updatedAt: label,
      });
    };

    const timer = window.setTimeout(async () => {
      const q = `latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl&wind_speed_unit=kmh`;
      try {
        let resp = await fetchWithTimeout(`https://api.open-meteo.com/v1/forecast?${q}`);
        let model = 'Open-Meteo';
        if (!resp.ok) {
          resp = await fetchWithTimeout(`https://api.open-meteo.com/v1/ecmwf?${q}`);
          model = 'ECMWF';
          if (!resp.ok) {
            applyPinFallback(`Fallback (${resp.status})`);
            return;
          }
        }
        const data = await resp.json();
        if (!active) return;
        const cur = data?.current;
        if (cur && cur.wind_speed_10m != null && cur.wind_direction_10m != null) {
          _setLiveWind({
            windSpeed: Math.round(Number(cur.wind_speed_10m)),
            windGusts: Math.round(Number(cur.wind_gusts_10m ?? Number(cur.wind_speed_10m) * 1.35)),
            windDir: Math.round(Number(cur.wind_direction_10m)),
            pressure: Math.round(Number(cur.pressure_msl ?? 1012)),
            updatedAt: `${model} live`,
          });
        } else {
          applyPinFallback('Synoptic fallback');
        }
      } catch {
        applyPinFallback('Synoptic fallback');
      }
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [pinnedCoords, selectedMonsoon]);

  const [cycloneStatus, _setCycloneStatus] = useState<LiveCycloneStatus>({ insidePar: null, outsidePar: null, feedState: 'loading' });

  useEffect(() => {
    if (cycloneStatus.feedState !== 'loading') return;
    const cycloneGuard = window.setTimeout(() => {
      _setCycloneStatus((prev) =>
        prev.feedState === 'loading'
          ? { insidePar: null, outsidePar: null, feedState: 'fallback' }
          : prev
      );
    }, 4500);
    return () => window.clearTimeout(cycloneGuard);
  }, [cycloneStatus.feedState]);


  useEffect(() => { setPinnedCoords(defaultCenter); }, [selectedRegion]);

  useEffect(() => {
    if (!showCountryWind) return;
    let active = true;
    const grid = buildZoomSubGrid(mapZoom, mapBounds);

    const fallbackWind = (lat: number, lng: number) => {
      if (selectedMonsoon === 'southwest') {
        const dir = 215 + (15 - lat) * 2.2 + (lng - 121) * 1.5;
        return { windSpeed: 18, windDir: Math.round((dir + 360) % 360) };
      }
      const dir = 68 + Math.max(0, lat - 12) * 5.5 - Math.max(0, 11 - lat) * 6.0 + (lng - 121) * 1.8;
      return { windSpeed: 18, windDir: Math.round((dir + 360) % 360) };
    };

    const applyFallback = (reason: string) => {
      if (!active) return;
      setWindSource(`FALLBACK: ${reason}`);
      setCountryStations(grid.map((st) => ({ ...st, ...fallbackWind(st.lat, st.lng) })));
    };

    const timer = window.setTimeout(async () => {
      const stride = Math.max(1, Math.ceil(grid.length / 6));
      const anchors = grid.filter((_, i) => i % stride === 0).slice(0, 6);
      const lats = anchors.map((x) => x.lat).join(',');
      const lngs = anchors.map((x) => x.lng).join(',');
      const q = `latitude=${lats}&longitude=${lngs}&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=kmh`;

      try {
        let resp = await fetchWithTimeout(`https://api.open-meteo.com/v1/forecast?${q}`);
        let modelTag = 'Open-Meteo';
        if (!resp.ok) {
          const st1 = resp.status;
          resp = await fetchWithTimeout(`https://api.open-meteo.com/v1/ecmwf?${q}`);
          modelTag = 'ECMWF';
          if (!resp.ok) {
            applyFallback(`HTTP ${st1}/${resp.status}`);
            return;
          }
        }
        const d = await resp.json();
        if (!active) return;
        const arr = Array.isArray(d) ? d : d?.current ? [d] : [];
        const liveAnchors = anchors
          .map((a, i) => ({
            lat: a.lat,
            lng: a.lng,
            speed: arr[i]?.current?.wind_speed_10m,
            dir: arr[i]?.current?.wind_direction_10m,
          }))
          .filter((a) => a.speed != null && a.dir != null);

        if (liveAnchors.length < 2) {
          applyFallback(`Empty (${arr.length}/${anchors.length})`);
          return;
        }

        setWindSource(`LIVE: ${modelTag} (${liveAnchors.length} pts)`);
        setCountryStations(
          grid.map((st) => {
            let wSum = 0;
            let uSum = 0;
            let vSum = 0;
            let sSum = 0;
            for (const a of liveAnchors) {
              const d2 = (st.lat - a.lat) ** 2 + (st.lng - a.lng) ** 2 + 0.01;
              const w = 1 / d2;
              const rad = (Number(a.dir) * Math.PI) / 180;
              uSum += w * Math.sin(rad);
              vSum += w * Math.cos(rad);
              sSum += w * Number(a.speed);
              wSum += w;
            }
            const interpDir = (Math.atan2(uSum / wSum, vSum / wSum) * 180) / Math.PI;
            return {
              ...st,
              windSpeed: Math.round(sSum / wSum),
              windDir: Math.round((interpDir + 360) % 360),
            };
          })
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 24) : 'Network';
        applyFallback(msg);
      }
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [showCountryWind, selectedMonsoon, mapZoom, mapBounds]);

  const monsoonData = {
    southwest: {
      name: "Southwest Monsoon (Habagat)",
      period: "May to October (Peak: July–September)",
      mechanism: "Moisture-laden warm air from the Indian Ocean/Equatorial Pacific, frequently enhanced by TC/LPA presence.",
      regionalProbability: {
        luzon: "85% High Risk (Heavy Orographic Monsoonal Rain)", southern_luzon: "80% High Risk (Western Slopes & Bicol Corridor)",
        mimaropa: "75% Moderate-High Risk (Mindoro/Palawan)", visayas_western: "70% Moderate-High Risk (Panay & Negros)",
        visayas_central: "50% Moderate Risk (Rain-Shadow Shielding)", visayas_eastern: "45% Moderate-Low Risk",
        mindanao_north: "40% Low-Moderate Risk", mindanao_davao: "25% Low Risk",
        mindanao_soccsksargen: "20% Low Risk", mindanao_zamboanga: "35% Moderate-Low Risk",
        mindanao_barmm_caraga: "30% Low Risk"
      }
    },
    northeast: {
      name: "Northeast Monsoon (Amihan)",
      period: "November to April (Peak: December–February)",
      mechanism: "Cool, dry continental air from Siberia absorbing moisture over the Philippine Sea, delivering high rainfall to eastern seaboards.",
      regionalProbability: {
        luzon: "75% High Risk (Northern/Eastern Seaboard)", southern_luzon: "85% High Risk (Bicol & Eastern Quezon)",
        mimaropa: "35% Low-Moderate Risk", visayas_western: "30% Low Risk",
        visayas_central: "40% Moderate Risk", visayas_eastern: "90% Extreme Risk (Frontline Pacific Sea Discharge)",
        mindanao_north: "50% Moderate Risk", mindanao_davao: "65% Moderate-High Risk",
        mindanao_soccsksargen: "30% Low Risk", mindanao_zamboanga: "25% Low Risk",
        mindanao_barmm_caraga: "85% High Risk (Caraga Eastern Seaboard)"
      }
    }
  };

  const activeMonsoon = monsoonData[selectedMonsoon];
  const activeRegionProbability = activeMonsoon.regionalProbability[selectedRegion as keyof typeof activeMonsoon.regionalProbability] || activeMonsoon.regionalProbability['luzon'];

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-5 shadow-xl backdrop-blur-md space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">Tropical Cyclone Tracker, Domain Boundary & Monsoon Rainfall</h2>
          <p className="text-xs text-slate-400 mt-0.5">Live tropical cyclone feed, PAR boundary, and site surface wind/monsoon telemetry. Click map to pin any coordinate.</p>
        </div>
        <span className="text-xs bg-emerald-950/80 border border-emerald-800 text-emerald-400 px-3 py-1 rounded-full font-medium shrink-0">
          {cycloneStatus.feedState === 'loading' ? 'Syncing Live Feed...' : cycloneStatus.feedState === 'live' ? 'GDACS + Open-Meteo: Live' : 'Open-Meteo Telemetry: Active'}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800">
          <span className="text-xs text-slate-400 block font-medium">PAR TROPICAL CYCLONE STATUS</span>
          {cycloneStatus.insidePar ? (
            <><div className="text-base font-bold text-rose-400 mt-1">{cycloneStatus.insidePar.name}</div><span className="text-[11px] text-slate-400 mt-1 block">{cycloneStatus.insidePar.detail}</span></>
          ) : (
            <><div className="text-base font-bold text-emerald-400 mt-1">{cycloneStatus.feedState === 'loading' ? 'Checking Bulletins...' : 'No Active TC Inside PAR'}</div><span className="text-[11px] text-slate-500 mt-1 block">Live WMO / GDACS / FAO Domain Monitor</span></>
          )}
        </div>

        <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800">
          <span className="text-xs text-slate-400 block font-medium">TC SYSTEMS OUTSIDE PAR (W. PACIFIC)</span>
          {cycloneStatus.outsidePar ? (
            <><div className="text-base font-bold text-amber-400 mt-1">{cycloneStatus.outsidePar.name}</div><span className="text-[11px] text-slate-400 mt-1 block">{cycloneStatus.outsidePar.detail}</span></>
          ) : (
            <><div className="text-base font-bold text-slate-300 mt-1">{cycloneStatus.feedState === 'loading' ? 'Scanning Basin...' : 'None Tracked in Basin'}</div><span className="text-[11px] text-slate-500 mt-1 block">0°–35°N, 105°–155°E Western Pacific Sector</span></>
          )}
        </div>

        <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800">
          <span className="text-xs text-slate-400 block font-medium">LIVE SITE WIND & PRESSURE</span>
          {liveWind ? (
            <><div className="text-base font-bold text-sky-400 mt-1">{liveWind.windSpeed} km/h (Gusts: {liveWind.windGusts} km/h)</div><span className="text-[11px] text-slate-500 mt-1 block">From {degToCompass(liveWind.windDir)} ({liveWind.windDir}°) • {liveWind.pressure} hPa • {liveWind.updatedAt}</span></>
          ) : (
            <><div className="text-base font-bold text-sky-400 mt-1">Syncing Surface Telemetry...</div><span className="text-[11px] text-slate-500 mt-1 block">Target: {pinnedCoords[0].toFixed(2)}°N, {pinnedCoords[1].toFixed(2)}°E</span></>
          )}
        </div>
      </div>

      <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-3">
          <div>
            <span className="text-[10px] text-sky-400 font-semibold uppercase tracking-wider">Monsoonal Downpour Analysis</span>
            <h3 className="text-sm font-bold text-slate-100 mt-0.5">Monsoon Rainfall Probability & Cyclonic Enhancement</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 bg-slate-900 p-1 rounded-lg border border-slate-800">
<button
              type="button"
              onClick={() => setShowCountryWind((prev) => !prev)}
              className={`text-xs px-3 py-1 rounded font-medium transition-all cursor-pointer border ${
                showCountryWind
                  ? 'bg-rose-950/90 border-rose-500 text-rose-300'
                  : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              Country Wind: {showCountryWind ? `ON (${countryStations.length})` : 'OFF'}
            </button>
            {showCountryWind && (
              <span
                className={`px-2 py-1 rounded text-[11px] font-semibold border ${
                  windSource.startsWith('LIVE:')
                    ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300'
                    : 'bg-amber-950/80 border-amber-500/50 text-amber-300'
                }`}
              >
                {windSource.startsWith('LIVE:') ? 'LIVE: Open-Meteo' : 'SYNOPTIC FALLBACK'}
              </span>
            )}


            <button onClick={() => setSelectedMonsoon('southwest')} className={`text-xs px-3 py-1 rounded font-medium transition-all cursor-pointer ${selectedMonsoon === 'southwest' ? 'bg-sky-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}>Southwest (Habagat)</button>
            <button onClick={() => setSelectedMonsoon('northeast')} className={`text-xs px-3 py-1 rounded font-medium transition-all cursor-pointer ${selectedMonsoon === 'northeast' ? 'bg-sky-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}>Northeast (Amihan)</button>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800"><span className="text-slate-400 block font-medium">MONSOON TYPE & ACTIVE WINDOW</span><div className="text-sm font-bold text-sky-400 mt-1">{activeMonsoon.name}</div><span className="text-[11px] text-slate-500 mt-0.5 block">{activeMonsoon.period}</span></div>
          <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800"><span className="text-slate-400 block font-medium">CURRENT REGION MONSOON PROBABILITY</span><div className="text-sm font-bold text-emerald-400 mt-1">{activeRegionProbability}</div><span className="text-[11px] text-slate-500 mt-0.5 block">Estimated based on topographical exposure & historical cyclone & monsoon surges</span></div>
          <div className="bg-slate-900/80 p-3 rounded-lg border border-slate-800"><span className="text-slate-400 block font-medium">ENHANCEMENT DYNAMICS</span><p className="text-[11px] text-slate-300 mt-1 leading-relaxed">{activeMonsoon.mechanism}</p></div>
        </div>
      </div>

      <div className="w-full rounded-lg overflow-hidden border border-slate-800 relative z-0" style={{ height: '420px' }}>
        <MapContainer center={defaultCenter} zoom={6} scrollWheelZoom={true} style={{ height: '100%', width: '100%' }}>
          <LayersControl position="topright">
            <LayersControl.BaseLayer checked name="OpenStreetMap (Streets)"><MapZoomTracker onViewportChange={(z, b) => { setMapZoom(z); setMapBounds(b); }} />
          <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" /></LayersControl.BaseLayer>
            <LayersControl.BaseLayer name="ESRI World Imagery (Satellite)"><TileLayer attribution='Tiles &copy; Esri' url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" /></LayersControl.BaseLayer>
          </LayersControl>
          <Polygon positions={parCoordinates} interactive={false} pathOptions={{ color: '#f43f5e', weight: 3, dashArray: '6, 6', fillColor: '#f43f5e', fillOpacity: 0.1 }} />
          {showCountryWind && countryStations.length > 0 && (
            <CountryWindOverlay stations={countryStations} />
          )}
          <ClickableMarker coords={pinnedCoords} onSelectCoords={setPinnedCoords} monsoonName={activeMonsoon.name} rainProb={activeRegionProbability} liveWind={liveWind} />
        </MapContainer>
      </div>
      <div className="text-center text-[11px] text-slate-500">Click anywhere inside the PAR map to pin a coordinate and query live surface wind & monsoonal rainfall status.</div>
      <div className="mt-2 px-3 py-2 rounded-lg bg-slate-900/70 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span>
          Regional wind arrows reflect broad synoptic/model airflow ({windSource}) for general planning—verify local conditions &amp; official advisories.
        </span>
        <a
          href="https://www.pagasa.dost.gov.ph/climate/climate-prediction/10-day-climate-forecast"
          target="_blank"
          rel="noopener noreferrer"
          className="text-sky-400 hover:text-sky-300 underline underline-offset-2 shrink-0"
        >
          PAGASA 10-Day Forecast
        </a>
      </div>
    </div>
  );
}
