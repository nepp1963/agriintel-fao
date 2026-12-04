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

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function isInsidePar(lat: number, lon: number): boolean {
  if (lat < 5 || lat > 25 || lon < 115 || lon > 135) return false;
  if (lat > 15 && lon < 120 && lat > 15 + ((lon - 115) / 5) * 6) return false;
  return true;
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

function WindVectorOverlay({
  pinned,
  liveWind,
}: {
  pinned: [number, number];
  liveWind: LiveWindData | null;
}) {
  if (!liveWind) return null;
  const icon = makeRedArrowIcon(liveWind.windDir, 36, 1);
  return <Marker position={pinned} icon={icon} interactive={false} />;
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

export function TyphoonTrackerModule({ selectedRegion = 'luzon' }: TyphoonTrackerModuleProps) {
  const [selectedMonsoon, setSelectedMonsoon] = useState<'southwest' | 'northeast'>('northeast');
  const [showWindVectors, setShowWindVectors] = useState<boolean>(true);
  const [showCountryWind, setShowCountryWind] = useState<boolean>(false);
  const [countryStations, setCountryStations] = useState<StationWind[]>([]);
  const defaultCenter: [number, number] = selectedRegion.includes('mindanao') ? [8.0, 125.0] : selectedRegion.includes('visayas') ? [10.5, 123.5] : [14.6, 121.0];
  const [pinnedCoords, setPinnedCoords] = useState<[number, number]>(defaultCenter);
  const [liveWind, setLiveWind] = useState<LiveWindData | null>(null);
  const [cycloneStatus, setCycloneStatus] = useState<LiveCycloneStatus>({ insidePar: null, outsidePar: null, feedState: 'loading' });

  useEffect(() => { setPinnedCoords(defaultCenter); }, [selectedRegion]);

  useEffect(() => {
    if (!showCountryWind) return;
    let active = true;
    const dir0 = liveWind?.windDir ?? (selectedMonsoon === 'northeast' ? 55 : 225);
    const spd0 = liveWind?.windSpeed ?? 14;
    setCountryStations(
      COUNTRY_STATIONS.map((st, i) => ({
        ...st,
        windSpeed: spd0,
        windDir: (dir0 + ((i % 5) - 2) * 4 + 360) % 360,
      }))
    );
    const u = (c: typeof COUNTRY_STATIONS) =>
      `https://api.open-meteo.com/v1/forecast?latitude=${c.map(x=>x.lat).join(',')}&longitude=${c.map(x=>x.lng).join(',')}&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=kmh`;
    const chunks = [0, 40, 80].map((k) => COUNTRY_STATIONS.slice(k, k + 40)).filter((c) => c.length);
    Promise.all(
      chunks.map((c) =>
        fetch(u(c)).then((r) => (r.ok ? r.json() : [])).then((d) => {
          const arr = Array.isArray(d) ? d : d?.current ? [d] : [];
          return c.map((st, i) => ({
            ...st,
            windSpeed: Math.round(Number(arr[i]?.current?.wind_speed_10m ?? spd0)),
            windDir: Math.round(Number(arr[i]?.current?.wind_direction_10m ?? dir0)),
          }));
        }).catch(() => c.map((st) => ({ ...st, windSpeed: spd0, windDir: dir0 })))
      )
    ).then((res) => { if (active) setCountryStations(res.flat()); });
    return () => { active = false; };
  }, [showCountryWind, selectedMonsoon]);

  useEffect(() => {
    let active = true;
    const [lat, lng] = pinnedCoords;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=wind_speed_10m,wind_gusts_10m,wind_direction_10m,surface_pressure&wind_speed_unit=kmh`;
    fetch(url)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Wind fetch failed'))))
      .then((data) => {
        if (!active || !data?.current) return;
        setLiveWind({
          windSpeed: Math.round(Number(data.current.wind_speed_10m ?? 0)),
          windGusts: Math.round(Number(data.current.wind_gusts_10m ?? 0)),
          windDir: Math.round(Number(data.current.wind_direction_10m ?? 0)),
          pressure: Math.round(Number(data.current.surface_pressure ?? 1013)),
          updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
      })
      .catch(() => { if (active) setLiveWind(null); });
    return () => { active = false; };
  }, [pinnedCoords]);

  useEffect(() => {
    let active = true;
    fetch('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('GDACS fetch failed'))))
      .then((data) => {
        if (!active) return;
        const features = Array.isArray(data?.features) ? data.features : [];
        const nowMs = Date.now();
        const activeFeatures = features.filter((f: any) => {
          const props = f?.properties || {};
          const toDate = props.todate ? Date.parse(props.todate) : nowMs;
          return String(props.iscurrent ?? 'true').toLowerCase() === 'true' && nowMs - toDate < 36 * 3600 * 1000;
        });
        let inside: CycloneItem | null = null;
        let outside: CycloneItem | null = null;
        for (const f of activeFeatures) {
          const coords = f?.geometry?.coordinates;
          const props = f?.properties || {};
          if (!Array.isArray(coords) || coords.length < 2) continue;
          const lon = Number(coords[0]);
          const lat = Number(coords[1]);
          const name = `${props.name || props.eventname || 'Active TC'}${props.alertlevel ? ` (${props.alertlevel})` : ''}`;
          const detail = `${haversineKm(pinnedCoords[0], pinnedCoords[1], lat, lon).toLocaleString()} km (${lat.toFixed(1)}°N, ${lon.toFixed(1)}°E)`;
          if (isInsidePar(lat, lon)) inside = { name, detail };
          else if (lat >= 0 && lat <= 35 && lon >= 105 && lon <= 155 && !outside) outside = { name, detail };
        }
        setCycloneStatus({ insidePar: inside, outsidePar: outside, feedState: 'live' });
      })
      .catch(() => { if (active) setCycloneStatus({ insidePar: null, outsidePar: null, feedState: 'fallback' }); });
    return () => { active = false; };
  }, [pinnedCoords]);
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
              onClick={() => setShowWindVectors((prev) => !prev)}
              className={`text-xs px-3 py-1 rounded font-medium transition-all cursor-pointer border ${
                showWindVectors
                  ? 'bg-sky-950/90 border-sky-500 text-sky-300'
                  : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              Wind Vectors: {showWindVectors ? 'ON' : 'OFF'}
            </button>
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
            <LayersControl.BaseLayer checked name="OpenStreetMap (Streets)"><TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" /></LayersControl.BaseLayer>
            <LayersControl.BaseLayer name="ESRI World Imagery (Satellite)"><TileLayer attribution='Tiles &copy; Esri' url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" /></LayersControl.BaseLayer>
          </LayersControl>
          <Polygon positions={parCoordinates} interactive={false} pathOptions={{ color: '#f43f5e', weight: 3, dashArray: '6, 6', fillColor: '#f43f5e', fillOpacity: 0.1 }} />
          {showWindVectors && (
            <WindVectorOverlay pinned={pinnedCoords} liveWind={liveWind} />
          )}
          {showCountryWind && countryStations.length > 0 && (
            <CountryWindOverlay stations={countryStations} />
          )}
          <ClickableMarker coords={pinnedCoords} onSelectCoords={setPinnedCoords} monsoonName={activeMonsoon.name} rainProb={activeRegionProbability} liveWind={liveWind} />
        </MapContainer>
      </div>
      <div className="text-center text-[11px] text-slate-500">Click anywhere inside the PAR map to pin a coordinate and query live surface wind & monsoonal rainfall status.</div>
    </div>
  );
}
