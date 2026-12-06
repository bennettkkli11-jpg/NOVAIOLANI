import type express from 'express';

export interface AirportRecord {
  icao: string;
  iata: string;
  name: string;
  location: string;
  country: string;
  lat: number;
  lon: number;
  altFeet: number;
}

export type FlightPhaseCode =
  | 'FINAL'
  | 'ARR'
  | 'DEP'
  | 'GND'
  | 'TAXI'
  | 'CRZ'
  | 'EMERG';

export interface RouteEndpoint {
  iata: string;
  icao: string;
  name: string;
  city: string;
}

export interface NormalizedFlightEntry {
  hex: string;
  callsign: string;
  iataFlight: string | null;
  registration: string;
  aircraftType: string;
  airline: string;
  category: string;
  phase: FlightPhaseCode;
  boardBucket: 'arr' | 'dep' | 'gnd' | 'ovf';
  routeOrigin: RouteEndpoint | null;
  routeDestination: RouteEndpoint | null;
  routeLabel: string;
  altBaro: number | 'ground' | null;
  altGeom: number | null;
  navAltMcp: number | null;
  groundSpeedKts: number | null;
  verticalRateFpm: number | null;
  trackDeg: number | null;
  headingDeg: number | null;
  squawk: string;
  emergency: string;
  lat: number | null;
  lon: number | null;
  distanceNm: number | null;
  bearingDeg: number | null;
  etaMinutes: number | null;
  etaLabel: string;
  estTimestampMs: number | null;
  seenSec: number | null;
  seenPosSec: number | null;
  rssi: number | null;
  isMilitary: boolean;
}

const KNOWN_AIRPORTS: Record<string, AirportRecord> = {
  PHNL: { icao: 'PHNL', iata: 'HNL', name: 'Daniel K. Inouye Intl', location: 'Honolulu, HI', country: 'US', lat: 21.3187, lon: -157.922, altFeet: 13 },
  PHOG: { icao: 'PHOG', iata: 'OGG', name: 'Kahului Airport', location: 'Kahului, HI', country: 'US', lat: 20.8986, lon: -156.4305, altFeet: 54 },
  PHKO: { icao: 'PHKO', iata: 'KOA', name: 'Ellison Onizuka Kona Intl', location: 'Kailua-Kona, HI', country: 'US', lat: 19.7388, lon: -156.0456, altFeet: 47 },
  PHLI: { icao: 'PHLI', iata: 'LIH', name: 'Lihue Airport', location: 'Lihue, HI', country: 'US', lat: 21.976, lon: -159.339, altFeet: 153 },
  KLAX: { icao: 'KLAX', iata: 'LAX', name: 'Los Angeles Intl', location: 'Los Angeles, CA', country: 'US', lat: 33.9425, lon: -118.4081, altFeet: 128 },
  KSFO: { icao: 'KSFO', iata: 'SFO', name: 'San Francisco Intl', location: 'San Francisco, CA', country: 'US', lat: 37.6213, lon: -122.379, altFeet: 13 },
  KJFK: { icao: 'KJFK', iata: 'JFK', name: 'John F. Kennedy Intl', location: 'New York, NY', country: 'US', lat: 40.6413, lon: -73.7781, altFeet: 13 },
  KORD: { icao: 'KORD', iata: 'ORD', name: "O'Hare Intl", location: 'Chicago, IL', country: 'US', lat: 41.9742, lon: -87.9073, altFeet: 680 },
  KATL: { icao: 'KATL', iata: 'ATL', name: 'Hartsfield-Jackson Intl', location: 'Atlanta, GA', country: 'US', lat: 33.6407, lon: -84.4277, altFeet: 1026 },
  KDFW: { icao: 'KDFW', iata: 'DFW', name: 'Dallas/Fort Worth Intl', location: 'Dallas, TX', country: 'US', lat: 32.8998, lon: -97.0403, altFeet: 607 },
  KDEN: { icao: 'KDEN', iata: 'DEN', name: 'Denver Intl', location: 'Denver, CO', country: 'US', lat: 39.8561, lon: -104.6737, altFeet: 5434 },
  KSEA: { icao: 'KSEA', iata: 'SEA', name: 'Seattle-Tacoma Intl', location: 'Seattle, WA', country: 'US', lat: 47.4502, lon: -122.3088, altFeet: 433 },
  KLAS: { icao: 'KLAS', iata: 'LAS', name: 'Harry Reid Intl', location: 'Las Vegas, NV', country: 'US', lat: 36.084, lon: -115.1537, altFeet: 2181 },
  KMIA: { icao: 'KMIA', iata: 'MIA', name: 'Miami Intl', location: 'Miami, FL', country: 'US', lat: 25.7959, lon: -80.287, altFeet: 9 },
  KBOS: { icao: 'KBOS', iata: 'BOS', name: 'Boston Logan Intl', location: 'Boston, MA', country: 'US', lat: 42.3656, lon: -71.0096, altFeet: 20 },
  KEWR: { icao: 'KEWR', iata: 'EWR', name: 'Newark Liberty Intl', location: 'Newark, NJ', country: 'US', lat: 40.6895, lon: -74.1745, altFeet: 18 },
  KIAD: { icao: 'KIAD', iata: 'IAD', name: 'Washington Dulles Intl', location: 'Dulles, VA', country: 'US', lat: 38.9531, lon: -77.4565, altFeet: 313 },
  EGLL: { icao: 'EGLL', iata: 'LHR', name: 'London Heathrow', location: 'London, UK', country: 'GB', lat: 51.47, lon: -0.4543, altFeet: 83 },
  LFPG: { icao: 'LFPG', iata: 'CDG', name: 'Paris Charles de Gaulle', location: 'Paris, FR', country: 'FR', lat: 49.0097, lon: 2.5479, altFeet: 392 },
  EDDF: { icao: 'EDDF', iata: 'FRA', name: 'Frankfurt Airport', location: 'Frankfurt, DE', country: 'DE', lat: 50.0379, lon: 8.5622, altFeet: 364 },
  RJTT: { icao: 'RJTT', iata: 'HND', name: 'Tokyo Haneda', location: 'Tokyo, JP', country: 'JP', lat: 35.5494, lon: 139.7798, altFeet: 21 },
  RJAA: { icao: 'RJAA', iata: 'NRT', name: 'Tokyo Narita', location: 'Tokyo, JP', country: 'JP', lat: 35.772, lon: 140.3929, altFeet: 141 },
  YSSY: { icao: 'YSSY', iata: 'SYD', name: 'Sydney Kingsford Smith', location: 'Sydney, AU', country: 'AU', lat: -33.9399, lon: 151.1753, altFeet: 21 },
  CYVR: { icao: 'CYVR', iata: 'YVR', name: 'Vancouver Intl', location: 'Vancouver, CA', country: 'CA', lat: 49.1967, lon: -123.1815, altFeet: 14 },
  WSSS: { icao: 'WSSS', iata: 'SIN', name: 'Singapore Changi', location: 'Singapore, SG', country: 'SG', lat: 1.3644, lon: 103.9915, altFeet: 22 },
  OMDB: { icao: 'OMDB', iata: 'DXB', name: 'Dubai Intl', location: 'Dubai, AE', country: 'AE', lat: 25.2532, lon: 55.3657, altFeet: 62 },
  KPHX: { icao: 'KPHX', iata: 'PHX', name: 'Phoenix Sky Harbor Intl', location: 'Phoenix, AZ', country: 'US', lat: 33.4343, lon: -112.0116, altFeet: 1135 },
  KCLT: { icao: 'KCLT', iata: 'CLT', name: 'Charlotte Douglas Intl', location: 'Charlotte, NC', country: 'US', lat: 35.214, lon: -80.9431, altFeet: 748 },
  KMSP: { icao: 'KMSP', iata: 'MSP', name: 'Minneapolis-St Paul Intl', location: 'Minneapolis, MN', country: 'US', lat: 44.8848, lon: -93.2223, altFeet: 841 },
  KDTW: { icao: 'KDTW', iata: 'DTW', name: 'Detroit Metro Wayne', location: 'Detroit, MI', country: 'US', lat: 42.2124, lon: -83.3534, altFeet: 645 },
  KIAH: { icao: 'KIAH', iata: 'IAH', name: 'George Bush Intercontinental', location: 'Houston, TX', country: 'US', lat: 29.9902, lon: -95.3368, altFeet: 97 },
  KBWI: { icao: 'KBWI', iata: 'BWI', name: 'Baltimore/Washington Intl', location: 'Baltimore, MD', country: 'US', lat: 39.1754, lon: -76.6684, altFeet: 146 },
  KDCA: { icao: 'KDCA', iata: 'DCA', name: 'Reagan National', location: 'Washington, DC', country: 'US', lat: 38.8512, lon: -77.0402, altFeet: 15 },
  KMCO: { icao: 'KMCO', iata: 'MCO', name: 'Orlando Intl', location: 'Orlando, FL', country: 'US', lat: 28.4312, lon: -81.3081, altFeet: 96 },
  KFLL: { icao: 'KFLL', iata: 'FLL', name: 'Fort Lauderdale Intl', location: 'Fort Lauderdale, FL', country: 'US', lat: 26.0742, lon: -80.1506, altFeet: 9 },
  KSLC: { icao: 'KSLC', iata: 'SLC', name: 'Salt Lake City Intl', location: 'Salt Lake City, UT', country: 'US', lat: 40.7899, lon: -111.9791, altFeet: 4227 },
  KSAN: { icao: 'KSAN', iata: 'SAN', name: 'San Diego Intl', location: 'San Diego, CA', country: 'US', lat: 32.7338, lon: -117.1933, altFeet: 17 },
  KPDX: { icao: 'KPDX', iata: 'PDX', name: 'Portland Intl', location: 'Portland, OR', country: 'US', lat: 45.5898, lon: -122.5951, altFeet: 31 },
  KAUS: { icao: 'KAUS', iata: 'AUS', name: 'Austin-Bergstrom Intl', location: 'Austin, TX', country: 'US', lat: 30.1975, lon: -97.6664, altFeet: 542 },
  PANC: { icao: 'PANC', iata: 'ANC', name: 'Ted Stevens Anchorage Intl', location: 'Anchorage, AK', country: 'US', lat: 61.1743, lon: -149.9962, altFeet: 151 },
};

const IATA_TO_ICAO: Record<string, string> = {};
for (const ap of Object.values(KNOWN_AIRPORTS)) {
  if (ap.iata) {
    IATA_TO_ICAO[ap.iata] = ap.icao;
  }
}

const AIRLINE_PREFIX_MAP: Record<string, string> = {
  AAL: 'American Airlines',
  ACA: 'Air Canada',
  AFR: 'Air France',
  AIC: 'Air India',
  ANA: 'All Nippon Airways',
  ASA: 'Alaska Airlines',
  ATN: 'Air Transport Intl',
  AWE: 'US Airways',
  BAW: 'British Airways',
  CPA: 'Cathay Pacific',
  DAL: 'Delta Air Lines',
  DLH: 'Lufthansa',
  EIN: 'Aer Lingus',
  EK: 'Emirates',
  ENY: 'Envoy Air',
  EVA: 'EVA Air',
  FDX: 'FedEx Express',
  FFT: 'Frontier Airlines',
  FIN: 'Finnair',
  HAL: 'Hawaiian Airlines',
  JAI: 'Jet Airways',
  JAL: 'Japan Airlines',
  JBU: 'JetBlue Airways',
  JIA: 'PSA Airlines',
  KAL: 'Korean Air',
  KLM: 'KLM Royal Dutch',
  NKS: 'Spirit Airlines',
  NZ: 'Air New Zealand',
  ANZ: 'Air New Zealand',
  PAL: 'Philippine Airlines',
  QFA: 'Qantas',
  QTR: 'Qatar Airways',
  RCH: 'USAF Air Mobility',
  RPA: 'Republic Airways',
  SAS: 'Scandinavian',
  SIA: 'Singapore Airlines',
  SKW: 'SkyWest Airlines',
  SWA: 'Southwest Airlines',
  SWR: 'Swiss Intl',
  THY: 'Turkish Airlines',
  UAE: 'Emirates',
  UAL: 'United Airlines',
  UPS: 'UPS Airlines',
  VIR: 'Virgin Atlantic',
  WJA: 'WestJet',
};

const airportCache = new Map<string, AirportRecord>();
for (const [k, v] of Object.entries(KNOWN_AIRPORTS)) {
  airportCache.set(k, v);
}

let cachedGlobalStats: {
  aircraft: number;
  beast: number;
  mlat: number;
  fetchedAt: number;
} | null = null;

export function decodeAirlineFromCallsign(callsign: string): string {
  const clean = callsign.trim().toUpperCase();
  if (!clean) return 'UNIDENTIFIED';
  if (/^N[0-9]/.test(clean) || /^[A-Z]-[A-Z0-9]{3,5}$/.test(clean)) {
    return 'General Aviation';
  }
  const prefix3 = clean.slice(0, 3);
  if (AIRLINE_PREFIX_MAP[prefix3]) {
    return AIRLINE_PREFIX_MAP[prefix3];
  }
  if (/^[A-Z]{3}\d/.test(clean)) {
    return `Carrier ${prefix3}`;
  }
  return 'Private / Ops';
}

export function angularDiffDeg(a: number, b: number): number {
  const diff = ((a - b + 540) % 360) - 180;
  return Math.abs(diff);
}

export function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R_NM = 3440.065;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R_NM * c;
}

export function bearingDegBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function normalizeAdsbAircraft(
  raw: Record<string, any>,
  refAirport?: AirportRecord | null
): NormalizedFlightEntry {
  const callsign = String(raw.flight || raw.r || raw.hex || '').trim().toUpperCase() || 'UNKNOWN';
  const hex = String(raw.hex || '').trim().toLowerCase();
  const registration = String(raw.r || '').trim().toUpperCase() || '—';
  const aircraftType = String(raw.t || '').trim().toUpperCase() || '—';
  const category = String(raw.category || '').trim().toUpperCase() || '—';
  const squawk = String(raw.squawk || '').trim() || '----';
  const emergency = String(raw.emergency || 'none').trim().toLowerCase();
  const isEmergency =
    (emergency && emergency !== 'none') ||
    squawk === '7500' ||
    squawk === '7600' ||
    squawk === '7700';

  const altBaro: number | 'ground' | null =
    raw.alt_baro === 'ground'
      ? 'ground'
      : typeof raw.alt_baro === 'number' && Number.isFinite(raw.alt_baro)
        ? Math.round(raw.alt_baro)
        : null;
  const altGeom =
    typeof raw.alt_geom === 'number' && Number.isFinite(raw.alt_geom) ? Math.round(raw.alt_geom) : null;
  const navAltMcp =
    typeof raw.nav_altitude_mcp === 'number' && Number.isFinite(raw.nav_altitude_mcp)
      ? Math.round(raw.nav_altitude_mcp)
      : null;
  const gs = typeof raw.gs === 'number' && Number.isFinite(raw.gs) ? Math.round(raw.gs) : null;
  const verticalRate =
    typeof raw.baro_rate === 'number' && Number.isFinite(raw.baro_rate)
      ? Math.round(raw.baro_rate)
      : typeof raw.geom_rate === 'number' && Number.isFinite(raw.geom_rate)
        ? Math.round(raw.geom_rate)
        : null;
  const track =
    typeof raw.track === 'number' && Number.isFinite(raw.track)
      ? Math.round(raw.track) % 360
      : typeof raw.true_heading === 'number' && Number.isFinite(raw.true_heading)
        ? Math.round(raw.true_heading) % 360
        : null;
  const heading =
    typeof raw.true_heading === 'number' && Number.isFinite(raw.true_heading)
      ? Math.round(raw.true_heading) % 360
      : track;

  const lat = typeof raw.lat === 'number' && Number.isFinite(raw.lat) ? Number(raw.lat.toFixed(5)) : null;
  const lon = typeof raw.lon === 'number' && Number.isFinite(raw.lon) ? Number(raw.lon.toFixed(5)) : null;

  let distanceNm: number | null =
    typeof raw.dst === 'number' && Number.isFinite(raw.dst) ? Number(raw.dst.toFixed(1)) : null;
  let bearingDeg: number | null =
    typeof raw.dir === 'number' && Number.isFinite(raw.dir) ? Math.round(raw.dir) % 360 : null;

  if (refAirport && lat !== null && lon !== null) {
    if (distanceNm === null) {
      distanceNm = Number(haversineNm(refAirport.lat, refAirport.lon, lat, lon).toFixed(1));
    }
    if (bearingDeg === null) {
      bearingDeg = Math.round(bearingDegBetween(refAirport.lat, refAirport.lon, lat, lon)) % 360;
    }
  }

  const dbFlags = typeof raw.dbFlags === 'number' ? raw.dbFlags : 0;
  const isMilitary = Boolean(dbFlags & 1) || callsign.startsWith('RCH');

  const fieldElev = refAirport?.altFeet ?? 0;
  const altNum = typeof altBaro === 'number' ? altBaro : altGeom;
  const agl = altNum !== null ? Math.max(0, altNum - fieldElev) : null;

  // Bearing from aircraft toward airport is bearingDeg + 180
  const inboundTrackAngle = bearingDeg !== null ? (bearingDeg + 180) % 360 : null;
  const headingTowardAirport =
    track !== null && inboundTrackAngle !== null ? angularDiffDeg(track, inboundTrackAngle) <= 68 : false;
  const headingAwayFromAirport =
    track !== null && bearingDeg !== null ? angularDiffDeg(track, bearingDeg) <= 68 : false;

  let phase: FlightPhaseCode = 'CRZ';
  let boardBucket: 'arr' | 'dep' | 'gnd' | 'ovf' = 'ovf';

  if (isEmergency) {
    phase = 'EMERG';
    boardBucket = altBaro === 'ground' ? 'gnd' : headingTowardAirport ? 'arr' : 'dep';
  } else if (altBaro === 'ground' || (agl !== null && agl < 120 && (gs ?? 0) < 48)) {
    phase = (gs ?? 0) >= 6 ? 'TAXI' : 'GND';
    boardBucket = 'gnd';
  } else if (
    distanceNm !== null &&
    distanceNm <= 28 &&
    agl !== null &&
    agl <= 6000 &&
    ((verticalRate !== null && verticalRate <= -250) || headingTowardAirport)
  ) {
    phase = distanceNm <= 14 && agl <= 3200 ? 'FINAL' : 'ARR';
    boardBucket = 'arr';
  } else if (
    distanceNm !== null &&
    distanceNm <= 65 &&
    ((verticalRate !== null && verticalRate <= -400 && (headingTowardAirport || distanceNm <= 35)) ||
      (agl !== null && agl <= 12000 && headingTowardAirport))
  ) {
    phase = 'ARR';
    boardBucket = 'arr';
  } else if (
    distanceNm !== null &&
    distanceNm <= 55 &&
    ((verticalRate !== null && verticalRate >= 400) || (headingAwayFromAirport && agl !== null && agl <= 18000))
  ) {
    phase = 'DEP';
    boardBucket = 'dep';
  } else if (agl !== null && agl <= 14000 && distanceNm !== null && distanceNm <= 35) {
    phase = verticalRate !== null && verticalRate < 0 ? 'ARR' : 'DEP';
    boardBucket = verticalRate !== null && verticalRate < 0 ? 'arr' : 'dep';
  }

  let etaMinutes: number | null = null;
  let etaLabel = 'ENRT';
  let estTimestampMs: number | null = null;

  if (phase === 'GND' || phase === 'TAXI') {
    etaLabel = phase === 'TAXI' ? 'TAXI' : 'AT GATE';
    estTimestampMs = Date.now();
  } else if (boardBucket === 'arr' && distanceNm !== null && gs !== null && gs >= 60) {
    const mins = Math.max(1, Math.round((distanceNm / gs) * 60));
    etaMinutes = mins;
    estTimestampMs = Date.now() + mins * 60_000;
    if (mins < 60) {
      etaLabel = `IN ${mins}M`;
    } else {
      etaLabel = `IN ${Math.floor(mins / 60)}H${String(mins % 60).padStart(2, '0')}`;
    }
  } else if (boardBucket === 'dep' && distanceNm !== null && gs !== null && gs >= 60) {
    const elapsedMin = Math.max(1, Math.round((distanceNm / gs) * 60));
    etaLabel = `DEP+${elapsedMin}M`;
    estTimestampMs = Date.now() - elapsedMin * 60_000;
  } else if (altNum !== null && altNum >= 18000) {
    etaLabel = `FL${Math.round(altNum / 100)}`;
  }

  return {
    hex,
    callsign,
    iataFlight: null,
    registration,
    aircraftType,
    airline: decodeAirlineFromCallsign(callsign),
    category,
    phase,
    boardBucket,
    routeOrigin: null,
    routeDestination: null,
    routeLabel: '---',
    altBaro,
    altGeom,
    navAltMcp,
    groundSpeedKts: gs,
    verticalRateFpm: verticalRate,
    trackDeg: track,
    headingDeg: heading,
    squawk,
    emergency,
    lat,
    lon,
    distanceNm,
    bearingDeg,
    etaMinutes,
    etaLabel,
    estTimestampMs,
    seenSec: typeof raw.seen === 'number' ? Number(raw.seen.toFixed(1)) : null,
    seenPosSec: typeof raw.seen_pos === 'number' ? Number(raw.seen_pos.toFixed(1)) : null,
    rssi: typeof raw.rssi === 'number' ? Number(raw.rssi.toFixed(1)) : null,
    isMilitary,
  };
}

interface CachedRouteResult {
  iataFlight: string | null;
  airlineName: string | null;
  origin: RouteEndpoint | null;
  destination: RouteEndpoint | null;
  fetchedAt: number;
}

const routeCache = new Map<string, CachedRouteResult>();
const ROUTE_CACHE_TTL_MS = 30 * 60 * 1000;

async function lookupCallsignRoute(callsign: string): Promise<CachedRouteResult | null> {
  const clean = callsign.trim().toUpperCase();
  if (!/^[A-Z]{2,3}\d{1,5}[A-Z]{0,3}$/.test(clean)) return null;

  const cached = routeCache.get(clean);
  if (cached && Date.now() - cached.fetchedAt < ROUTE_CACHE_TTL_MS) {
    return cached;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2400);
  try {
    const res = await fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(clean)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'NovaOS-FlightTerminal/1.0' },
      signal: controller.signal,
    });
    if (!res.ok) {
      const miss: CachedRouteResult = {
        iataFlight: null,
        airlineName: null,
        origin: null,
        destination: null,
        fetchedAt: Date.now(),
      };
      routeCache.set(clean, miss);
      return null;
    }
    const data = await res.json();
    const fr = data?.response?.flightroute;
    if (!fr) {
      const miss: CachedRouteResult = {
        iataFlight: null,
        airlineName: null,
        origin: null,
        destination: null,
        fetchedAt: Date.now(),
      };
      routeCache.set(clean, miss);
      return null;
    }
    const origin: RouteEndpoint | null = fr.origin
      ? {
          iata: String(fr.origin.iata_code || fr.origin.icao_code || '').toUpperCase(),
          icao: String(fr.origin.icao_code || '').toUpperCase(),
          name: String(fr.origin.name || ''),
          city: String(fr.origin.municipality || ''),
        }
      : null;
    const destination: RouteEndpoint | null = fr.destination
      ? {
          iata: String(fr.destination.iata_code || fr.destination.icao_code || '').toUpperCase(),
          icao: String(fr.destination.icao_code || '').toUpperCase(),
          name: String(fr.destination.name || ''),
          city: String(fr.destination.municipality || ''),
        }
      : null;
    const result: CachedRouteResult = {
      iataFlight: fr.callsign_iata ? String(fr.callsign_iata).toUpperCase() : null,
      airlineName: fr.airline?.name ? String(fr.airline.name) : null,
      origin,
      destination,
      fetchedAt: Date.now(),
    };
    routeCache.set(clean, result);
    return result;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function enrichFlightsWithRoutes(
  flights: NormalizedFlightEntry[],
  refAirport?: AirportRecord | null,
  maxLookups = 32
): Promise<NormalizedFlightEntry[]> {
  const candidates = flights
    .filter((f) => /^[A-Z]{2,3}\d{1,5}[A-Z]{0,3}$/.test(f.callsign))
    .slice(0, maxLookups);

  const uniqueCallsigns = Array.from(new Set(candidates.map((c) => c.callsign)));
  const resolved = new Map<string, CachedRouteResult>();

  // Bounded concurrency (16 at a time)
  for (let i = 0; i < uniqueCallsigns.length; i += 16) {
    const batch = uniqueCallsigns.slice(i, i + 16);
    const results = await Promise.all(
      batch.map(async (cs) => ({ cs, route: await lookupCallsignRoute(cs) }))
    );
    for (const item of results) {
      if (item.route) resolved.set(item.cs, item.route);
    }
  }

  return flights.map((f) => {
    const r = resolved.get(f.callsign);
    if (!r) return f;

    const origCode = r.origin?.iata || r.origin?.icao || '';
    const destCode = r.destination?.iata || r.destination?.icao || '';
    const routeLabel = origCode && destCode ? `${origCode} -> ${destCode}` : '---';

    let phase = f.phase;
    let boardBucket = f.boardBucket;
    if (refAirport && phase !== 'EMERG' && phase !== 'GND' && phase !== 'TAXI') {
      if (r.destination?.icao === refAirport.icao && boardBucket === 'ovf') {
        boardBucket = 'arr';
        phase = 'ARR';
      } else if (r.origin?.icao === refAirport.icao && boardBucket === 'ovf') {
        boardBucket = 'dep';
        phase = 'DEP';
      }
    }

    return {
      ...f,
      iataFlight: r.iataFlight || f.iataFlight,
      airline: r.airlineName || f.airline,
      routeOrigin: r.origin,
      routeDestination: r.destination,
      routeLabel,
      phase,
      boardBucket,
    };
  });
}

let upstreamKeyRevoked = false;
const upstreamCache = new Map<string, { data: any; fetchedAt: number }>();
const inFlightUpstream = new Map<string, Promise<any>>();
const UPSTREAM_TTL_MS = 45_000;

function getAdsbHeaders(includeAuth = true): Record<string, string> {
  const apiKey = (process.env.ADSB_LOL_API_KEY || '').trim();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'NovaOS-FlightTerminal/1.0',
  };
  if (includeAuth && !upstreamKeyRevoked && apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  return headers;
}

async function fetchAdsbJson(pathname: string): Promise<any> {
  const cached = upstreamCache.get(pathname);
  if (cached && Date.now() - cached.fetchedAt < UPSTREAM_TTL_MS) {
    return cached.data;
  }

  const existing = inFlightUpstream.get(pathname);
  if (existing) {
    return existing;
  }

  const work = (async () => {
    const attempt = async (includeAuth: boolean) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        return await fetch(`https://api.adsb.lol${pathname}`, {
          headers: getAdsbHeaders(includeAuth),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };

    let res = await attempt(true);
    if ((res.status === 401 || res.status === 403) && !upstreamKeyRevoked) {
      upstreamKeyRevoked = true;
      res = await attempt(false);
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`adsb.lol HTTP ${res.status}${body ? `: ${body.slice(0, 140)}` : ''}`);
    }
    const data = await res.json();
    upstreamCache.set(pathname, { data, fetchedAt: Date.now() });
    return data;
  })();

  inFlightUpstream.set(pathname, work);
  try {
    return await work;
  } finally {
    inFlightUpstream.delete(pathname);
  }
}

export async function resolveAirport(codeInput: string): Promise<AirportRecord> {
  const cleaned = String(codeInput || 'PHNL').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned || cleaned.length < 3 || cleaned.length > 4) {
    throw new Error('Enter a valid 3-letter IATA or 4-letter ICAO airport code.');
  }

  const candidateIcao =
    cleaned.length === 3
      ? IATA_TO_ICAO[cleaned] || `K${cleaned}`
      : cleaned;

  const cached = airportCache.get(candidateIcao) || airportCache.get(cleaned);
  if (cached) return cached;

  try {
    const data = await fetchAdsbJson(`/api/0/airport/${encodeURIComponent(candidateIcao)}`);
    if (data && typeof data.lat === 'number' && typeof data.lon === 'number') {
      const rec: AirportRecord = {
        icao: String(data.icao || candidateIcao).toUpperCase(),
        iata: String(data.iata || '').toUpperCase(),
        name: String(data.name || candidateIcao),
        location: String(data.location || ''),
        country: String(data.countryiso2 || ''),
        lat: Number(data.lat),
        lon: Number(data.lon),
        altFeet: typeof data.alt_feet === 'number' ? Math.round(data.alt_feet) : 0,
      };
      airportCache.set(rec.icao, rec);
      if (rec.iata) airportCache.set(rec.iata, rec);
      return rec;
    }
  } catch {
    // try alternate prefixes if user gave 3-letter non-K IATA fallback
  }

  throw new Error(`Airport code "${cleaned}" was not found in the ADSB.lol airport registry.`);
}

async function getGlobalNetworkStats() {
  if (cachedGlobalStats && Date.now() - cachedGlobalStats.fetchedAt < 30000) {
    return cachedGlobalStats;
  }
  try {
    const me = await fetchAdsbJson('/0/me');
    const g = me?.global || {};
    cachedGlobalStats = {
      aircraft: Number(g.aircraft || 0),
      beast: Number(g.beast || 0),
      mlat: Number(g.mlat || 0),
      fetchedAt: Date.now(),
    };
  } catch {
    // ignore /0/me failure
  }
  return cachedGlobalStats;
}

export function registerAdsbFlightRoutes(app: express.Application): void {
  // Airport Flight Schedule Board
  app.get('/api/flights/board', async (req, res) => {
    try {
      const airportQuery = String(req.query.airport || 'PHNL').trim();
      const radiusRaw = Number(req.query.radius || 80);
      const radius = Math.max(10, Math.min(250, Number.isFinite(radiusRaw) ? Math.round(radiusRaw) : 80));
      const mode = String(req.query.mode || 'all').toLowerCase();

      const airport = await resolveAirport(airportQuery);
      const [feed, globalStats] = await Promise.all([
        fetchAdsbJson(`/v2/lat/${airport.lat}/lon/${airport.lon}/dist/${radius}`),
        getGlobalNetworkStats(),
      ]);

      const rawList = Array.isArray(feed?.ac) ? feed.ac : [];
      const baseNormalized = rawList
        .map((item: any) => normalizeAdsbAircraft(item, airport))
        .filter((f: NormalizedFlightEntry) => Boolean(f.hex));

      // Pre-sort so route enrichment prioritizes the closest/most relevant flights
      const bucketWeight: Record<string, number> = {
        arr: 1,
        dep: 2,
        gnd: 3,
        ovf: 4,
      };
      baseNormalized.sort((a: NormalizedFlightEntry, b: NormalizedFlightEntry) => {
        if (a.phase === 'EMERG' && b.phase !== 'EMERG') return -1;
        if (b.phase === 'EMERG' && a.phase !== 'EMERG') return 1;
        const bw = (bucketWeight[a.boardBucket] || 9) - (bucketWeight[b.boardBucket] || 9);
        if (bw !== 0) return bw;
        return (a.distanceNm ?? 9999) - (b.distanceNm ?? 9999);
      });

      const normalized = await enrichFlightsWithRoutes(baseNormalized, airport, 32);

      const counts = {
        total: normalized.length,
        arr: normalized.filter((f: NormalizedFlightEntry) => f.boardBucket === 'arr').length,
        dep: normalized.filter((f: NormalizedFlightEntry) => f.boardBucket === 'dep').length,
        gnd: normalized.filter((f: NormalizedFlightEntry) => f.boardBucket === 'gnd').length,
        ovf: normalized.filter((f: NormalizedFlightEntry) => f.boardBucket === 'ovf').length,
        emerg: normalized.filter((f: NormalizedFlightEntry) => f.phase === 'EMERG').length,
      };

      const filtered =
        mode === 'arr' || mode === 'dep' || mode === 'gnd' || mode === 'ovf'
          ? normalized.filter((f: NormalizedFlightEntry) => f.boardBucket === mode)
          : normalized;

      return res.json({
        ok: true,
        authenticated: Boolean((process.env.ADSB_LOL_API_KEY || '').trim()),
        airport,
        radiusNm: radius,
        mode,
        fetchedAt: Date.now(),
        globalStats,
        counts,
        flights: filtered.slice(0, 200),
      });
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        error: err?.message || 'Unable to query ADSB.lol flight schedule feed.',
      });
    }
  });

  // Global Callsign / Hex / Reg / Type / Military Lookup
  app.get('/api/flights/lookup', async (req, res) => {
    try {
      const lookupType = String(req.query.type || 'callsign').toLowerCase();
      const q = String(req.query.query || '').trim().toUpperCase();

      let endpoint = '/v2/mil';
      if (lookupType === 'callsign') {
        if (!q) throw new Error('Enter a flight callsign (e.g. UAL1, HAL10, SWA2624).');
        endpoint = `/v2/callsign/${encodeURIComponent(q)}`;
      } else if (lookupType === 'hex') {
        if (!q) throw new Error('Enter an ICAO24 hex address (e.g. AC1042).');
        endpoint = `/v2/hex/${encodeURIComponent(q.toLowerCase())}`;
      } else if (lookupType === 'reg') {
        if (!q) throw new Error('Enter a tail registration (e.g. N8769Q).');
        endpoint = `/v2/reg/${encodeURIComponent(q)}`;
      } else if (lookupType === 'type') {
        if (!q) throw new Error('Enter an ICAO aircraft type code (e.g. B738, A320, B789).');
        endpoint = `/v2/type/${encodeURIComponent(q)}`;
      } else if (lookupType === 'mil') {
        endpoint = '/v2/mil';
      } else {
        throw new Error('Unsupported lookup type.');
      }

      const refAirportCode = String(req.query.refAirport || '').trim();
      let refAirport: AirportRecord | null = null;
      if (refAirportCode) {
        refAirport = await resolveAirport(refAirportCode).catch(() => null);
      }

      const [feed, globalStats] = await Promise.all([
        fetchAdsbJson(endpoint),
        getGlobalNetworkStats(),
      ]);

      const rawList = Array.isArray(feed?.ac) ? feed.ac : [];
      const baseNormalized = rawList
        .map((item: any) => normalizeAdsbAircraft(item, refAirport))
        .slice(0, 200);
      const flights = await enrichFlightsWithRoutes(baseNormalized, refAirport, 24);

      return res.json({
        ok: true,
        authenticated: Boolean((process.env.ADSB_LOL_API_KEY || '').trim()),
        lookupType,
        query: q || 'MILITARY',
        fetchedAt: Date.now(),
        globalStats,
        flights,
      });
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        error: err?.message || 'Unable to query ADSB.lol lookup endpoint.',
      });
    }
  });

  // Resolve airport info
  app.get('/api/flights/airport/:code', async (req, res) => {
    try {
      const airport = await resolveAirport(req.params.code);
      return res.json({ ok: true, airport });
    } catch (err: any) {
      return res.status(404).json({ ok: false, error: err?.message || 'Airport not found' });
    }
  });

  // Amadeus Availability (AN<DDMMM><ORIG><DEST> e.g. AN15DECJFKLAX)
  app.get('/api/flights/an', async (req, res) => {
    try {
      const rawCmd = String(req.query.cmd || '').trim();
      const parsed = rawCmd
        ? parseAnCommand(rawCmd)
        : {
            command: `AN${String(req.query.date || formatTodayDdMmm()).toUpperCase()}${String(req.query.origin || 'JFK').toUpperCase()}${String(req.query.dest || 'LAX').toUpperCase()}`,
            dateStr: String(req.query.date || formatTodayDdMmm()).toUpperCase(),
            origin: String(req.query.origin || 'JFK').toUpperCase(),
            dest: String(req.query.dest || 'LAX').toUpperCase(),
            airlineFilter: req.query.airline ? String(req.query.airline).toUpperCase() : null,
          };

      if (!parsed) {
        throw new Error(
          'Invalid AN format. Expected AN<DDMMM><ORIG><DEST>, e.g. AN15DECJFKLAX or AN 15DEC HNL LAX.'
        );
      }

      const [originAirport, destAirport, globalStats] = await Promise.all([
        resolveAirport(parsed.origin),
        resolveAirport(parsed.dest),
        getGlobalNetworkStats(),
      ]);

      const sameAirport = originAirport.icao === destAirport.icao;
      const routeDistanceNm = sameAirport
        ? 0
        : Math.round(haversineNm(originAirport.lat, originAirport.lon, destAirport.lat, destAirport.lon));
      const estBlockMinutes = sameAirport ? 0 : Math.round((routeDistanceNm / 440) * 60 + 25);
      const estBlockDuration = sameAirport
        ? '0:00'
        : `${Math.floor(estBlockMinutes / 60)}:${String(estBlockMinutes % 60).padStart(2, '0')}`;

      const gcPoint = (f: number): [number, number] => {
        const toRad = (deg: number) => (deg * Math.PI) / 180;
        const toDeg = (rad: number) => (rad * 180) / Math.PI;
        const p1 = toRad(originAirport.lat);
        const l1 = toRad(originAirport.lon);
        const p2 = toRad(destAirport.lat);
        const l2 = toRad(destAirport.lon);
        const d =
          2 *
          Math.asin(
            Math.sqrt(
              Math.sin((p2 - p1) / 2) ** 2 +
                Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2
            )
          );
        if (d === 0) return [originAirport.lat, originAirport.lon];
        const a = Math.sin((1 - f) * d) / Math.sin(d);
        const b = Math.sin(f * d) / Math.sin(d);
        const x = a * Math.cos(p1) * Math.cos(l1) + b * Math.cos(p2) * Math.cos(l2);
        const y = a * Math.cos(p1) * Math.sin(l1) + b * Math.cos(p2) * Math.sin(l2);
        const z = a * Math.sin(p1) + b * Math.sin(p2);
        return [
          Number(toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))).toFixed(2)),
          Number(toDeg(Math.atan2(y, x)).toFixed(2)),
        ];
      };

      const searchRadius = sameAirport ? 120 : 250;
      const wp1 = !sameAirport && routeDistanceNm > 1200 ? gcPoint(0.28) : !sameAirport && routeDistanceNm > 450 ? gcPoint(0.5) : null;
      const wp2 = !sameAirport && routeDistanceNm > 1200 ? gcPoint(0.78) : null;

      const [origFeed, destFeed, wp1Feed, wp2Feed] = await Promise.all([
        fetchAdsbJson(`/v2/lat/${originAirport.lat}/lon/${originAirport.lon}/dist/${searchRadius}`),
        sameAirport
          ? Promise.resolve(null)
          : fetchAdsbJson(`/v2/lat/${destAirport.lat}/lon/${destAirport.lon}/dist/${searchRadius}`),
        wp1
          ? fetchAdsbJson(`/v2/lat/${wp1[0]}/lon/${wp1[1]}/dist/250`).catch(() => null)
          : Promise.resolve(null),
        wp2
          ? fetchAdsbJson(`/v2/lat/${wp2[0]}/lon/${wp2[1]}/dist/250`).catch(() => null)
          : Promise.resolve(null),
      ]);

      const origList: NormalizedFlightEntry[] = (Array.isArray(origFeed?.ac) ? origFeed.ac : [])
        .map((item: any) => normalizeAdsbAircraft(item, originAirport))
        .filter((f: NormalizedFlightEntry) => Boolean(f.hex));

      const destList: NormalizedFlightEntry[] = sameAirport
        ? []
        : (Array.isArray(destFeed?.ac) ? destFeed.ac : [])
            .map((item: any) => normalizeAdsbAircraft(item, destAirport))
            .filter((f: NormalizedFlightEntry) => Boolean(f.hex));

      const corridorList: NormalizedFlightEntry[] = [
        ...(Array.isArray(wp1Feed?.ac) ? wp1Feed.ac : []),
        ...(Array.isArray(wp2Feed?.ac) ? wp2Feed.ac : []),
      ]
        .map((item: any) => normalizeAdsbAircraft(item, destAirport))
        .filter((f: NormalizedFlightEntry) => Boolean(f.hex));

      const combinedMap = new Map<string, NormalizedFlightEntry>();
      for (const f of [...origList, ...destList, ...corridorList]) {
        if (!combinedMap.has(f.hex)) combinedMap.set(f.hex, f);
      }
      let combined = Array.from(combinedMap.values());
      if (parsed.airlineFilter) {
        const af = parsed.airlineFilter;
        combined = combined.filter(
          (f) =>
            f.callsign.startsWith(af) ||
            (f.iataFlight && f.iataFlight.startsWith(af)) ||
            f.airline.toUpperCase().includes(af)
        );
      }

      const priorityScore = (f: NormalizedFlightEntry): number => {
        const isCommercial = /^[A-Z]{3}\d/.test(f.callsign);
        if (!isCommercial) return 9000;
        if (/^(FDX|UPS|GTI|ABX|CLX|ATN)/.test(f.callsign)) return 5000;
        const eqp = f.aircraftType || '';
        const isLongHaulEqp = /^(B77|B78|B76|B74|A35|A38|A33|A34|A21N|A321|B38M|B39M)/.test(eqp);
        if (routeDistanceNm > 1200 && isLongHaulEqp) return 10;
        if (routeDistanceNm > 1200 && /^(RYR|EZY|EWG|WZZ|VLG)/.test(f.callsign)) return 2500;
        return 100;
      };

      const commercialFirst = combined.sort((a, b) => {
        const ps = priorityScore(a) - priorityScore(b);
        if (ps !== 0) return ps;
        return (a.distanceNm ?? 9999) - (b.distanceNm ?? 9999);
      });

      const enriched = await enrichFlightsWithRoutes(commercialFirst, originAirport, 160);

      const exactMatches = enriched.filter(
        (f) =>
          f.routeOrigin &&
          f.routeDestination &&
          (f.routeOrigin.icao === originAirport.icao || f.routeOrigin.iata === originAirport.iata) &&
          (f.routeDestination.icao === destAirport.icao || f.routeDestination.iata === destAirport.iata)
      );

      const reverseMatches = sameAirport
        ? []
        : enriched.filter(
            (f) =>
              f.routeOrigin &&
              f.routeDestination &&
              (f.routeOrigin.icao === destAirport.icao || f.routeOrigin.iata === destAirport.iata) &&
              (f.routeDestination.icao === originAirport.icao ||
                f.routeDestination.iata === originAirport.iata)
          );

      const exactHexes = new Set([...exactMatches, ...reverseMatches].map((f) => f.hex));

      const originFlights = enriched
        .filter(
          (f) =>
            !exactHexes.has(f.hex) &&
            f.routeOrigin &&
            (f.routeOrigin.icao === originAirport.icao || f.routeOrigin.iata === originAirport.iata)
        )
        .slice(0, 40);

      const destFlights = sameAirport
        ? []
        : enriched
            .filter(
              (f) =>
                !exactHexes.has(f.hex) &&
                f.routeDestination &&
                (f.routeDestination.icao === destAirport.icao || f.routeDestination.iata === destAirport.iata)
            )
            .slice(0, 40);

      return res.json({
        ok: true,
        authenticated: Boolean((process.env.ADSB_LOL_API_KEY || '').trim()) && !upstreamKeyRevoked,
        command: parsed.command,
        dateStr: parsed.dateStr,
        airlineFilter: parsed.airlineFilter,
        origin: originAirport,
        dest: destAirport,
        routeDistanceNm,
        estBlockMinutes,
        estBlockDuration,
        fetchedAt: Date.now(),
        globalStats,
        exactMatches,
        reverseMatches,
        originFlights,
        destFlights,
      });
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        error: err?.message || 'Unable to execute AN availability query.',
      });
    }
  });
}

const MONTHS_3 = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function formatTodayDdMmm(now = new Date()): string {
  return `${String(now.getDate()).padStart(2, '0')}${MONTHS_3[now.getMonth()]}`;
}

export interface ParsedAnCommand {
  command: string;
  dateStr: string;
  origin: string;
  dest: string;
  airlineFilter: string | null;
}

export function parseAnCommand(input: string): ParsedAnCommand | null {
  const raw = String(input || '').trim().toUpperCase();
  if (!raw.startsWith('AN')) return null;

  let body = raw.slice(2).trim();
  let airlineFilter: string | null = null;
  const slashIdx = body.indexOf('/');
  if (slashIdx !== -1) {
    const mod = body.slice(slashIdx + 1).trim();
    body = body.slice(0, slashIdx).trim();
    const airlineMatch = mod.match(/^A([A-Z0-9]{2,3})$/);
    if (airlineMatch) {
      airlineFilter = airlineMatch[1];
    }
  }

  const compact = body.replace(/\s+/g, '');
  // Full AN15DECJFKLAX
  const mFull = compact.match(/^(\d{1,2}[A-Z]{3})([A-Z]{3})([A-Z]{3})$/);
  if (mFull) {
    const dateStr = mFull[1].length === 4 ? `0${mFull[1]}` : mFull[1];
    return {
      command: `AN${dateStr}${mFull[2]}${mFull[3]}${airlineFilter ? `/A${airlineFilter}` : ''}`,
      dateStr,
      origin: mFull[2],
      dest: mFull[3],
      airlineFilter,
    };
  }

  // Date + single airport AN15DECJFK (treats origin=dest=JFK)
  const mSingle = compact.match(/^(\d{1,2}[A-Z]{3})([A-Z]{3})$/);
  if (mSingle) {
    const dateStr = mSingle[1].length === 4 ? `0${mSingle[1]}` : mSingle[1];
    return {
      command: `AN${dateStr}${mSingle[2]}${airlineFilter ? `/A${airlineFilter}` : ''}`,
      dateStr,
      origin: mSingle[2],
      dest: mSingle[2],
      airlineFilter,
    };
  }

  // City pair without date: ANJFKLAX
  const mPair = compact.match(/^([A-Z]{3})([A-Z]{3})$/);
  if (mPair) {
    const dateStr = formatTodayDdMmm();
    return {
      command: `AN${dateStr}${mPair[1]}${mPair[2]}${airlineFilter ? `/A${airlineFilter}` : ''}`,
      dateStr,
      origin: mPair[1],
      dest: mPair[2],
      airlineFilter,
    };
  }

  return null;
}
