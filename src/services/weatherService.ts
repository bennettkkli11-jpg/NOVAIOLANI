/**
 * Weather Service for NovaOS
 * Automatically detects user location (GPS / Timezone / IP)
 * and retrieves real-time weather and 7-day forecasts from Open-Meteo.
 */

import { cookieService } from './cookieService';
import { syncPersonalTelemetry } from './userTelemetryClient';

export interface WeatherData {
  city: string;
  region: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  tempF: number;
  tempC: number;
  feelsLikeF: number;
  feelsLikeC: number;
  humidity: number;
  windMph: number;
  condition: string;
  weatherCode: number;
  precipitationInches: number;
  isDay: boolean;
  daily: Array<{
    date: string;
    dayName: string;
    tempMaxF: number;
    tempMinF: number;
    tempMaxC: number;
    tempMinC: number;
    weatherCode: number;
    condition: string;
    rainChance: number;
  }>;
  hourly: Array<{
    time: string;
    tempF: number;
    tempC: number;
    weatherCode: number;
    condition: string;
  }>;
}

// Timezone to default city mapping for instant accurate local adaptation
const TIMEZONE_CITY_MAP: Record<string, { city: string; region: string; country: string; lat: number; lon: number }> = {
  'Pacific/Honolulu': { city: 'Honolulu', region: 'Hawaii', country: 'US', lat: 21.3069, lon: -157.8583 },
  'America/Los_Angeles': { city: 'Los Angeles', region: 'California', country: 'US', lat: 34.0522, lon: -118.2437 },
  'America/New_York': { city: 'New York', region: 'New York', country: 'US', lat: 40.7128, lon: -74.006 },
  'America/Chicago': { city: 'Chicago', region: 'Illinois', country: 'US', lat: 41.8781, lon: -87.6298 },
  'America/Denver': { city: 'Denver', region: 'Colorado', country: 'US', lat: 39.7392, lon: -104.9903 },
  'America/Phoenix': { city: 'Phoenix', region: 'Arizona', country: 'US', lat: 33.4484, lon: -112.074 },
  'America/Anchorage': { city: 'Anchorage', region: 'Alaska', country: 'US', lat: 61.2181, lon: -149.9003 },
  'America/Toronto': { city: 'Toronto', region: 'Ontario', country: 'Canada', lat: 43.6532, lon: -79.3832 },
  'America/Vancouver': { city: 'Vancouver', region: 'British Columbia', country: 'Canada', lat: 49.2827, lon: -123.1207 },
  'Europe/London': { city: 'London', region: 'England', country: 'UK', lat: 51.5074, lon: -0.1278 },
  'Europe/Paris': { city: 'Paris', region: 'Île-de-France', country: 'France', lat: 48.8566, lon: 2.3522 },
  'Europe/Berlin': { city: 'Berlin', region: 'Berlin', country: 'Germany', lat: 52.52, lon: 13.405 },
  'Asia/Tokyo': { city: 'Tokyo', region: 'Kanto', country: 'Japan', lat: 35.6762, lon: 139.6503 },
  'Asia/Hong_Kong': { city: 'Hong Kong', region: 'Hong Kong', country: 'China', lat: 22.3193, lon: 114.1694 },
  'Asia/Singapore': { city: 'Singapore', region: 'Singapore', country: 'Singapore', lat: 1.3521, lon: 103.8198 },
  'Asia/Seoul': { city: 'Seoul', region: 'Seoul', country: 'South Korea', lat: 37.5665, lon: 126.978 },
  'Australia/Sydney': { city: 'Sydney', region: 'NSW', country: 'Australia', lat: -33.8688, lon: 151.2093 },
  'Australia/Melbourne': { city: 'Melbourne', region: 'Victoria', country: 'Australia', lat: -37.8136, lon: 144.9631 },
};

export function getWeatherConditionText(code: number): string {
  switch (code) {
    case 0:
      return 'Clear Sky';
    case 1:
      return 'Mainly Clear';
    case 2:
      return 'Partly Cloudy';
    case 3:
      return 'Overcast';
    case 45:
    case 48:
      return 'Foggy';
    case 51:
      return 'Light Drizzle';
    case 53:
      return 'Moderate Drizzle';
    case 55:
      return 'Dense Drizzle';
    case 61:
      return 'Slight Rain';
    case 63:
      return 'Moderate Rain';
    case 65:
      return 'Heavy Rain';
    case 71:
      return 'Slight Snow';
    case 73:
      return 'Moderate Snow';
    case 75:
      return 'Heavy Snow';
    case 80:
    case 81:
    case 82:
      return 'Rain Showers';
    case 85:
    case 86:
      return 'Snow Showers';
    case 95:
      return 'Thunderstorm';
    case 96:
    case 99:
      return 'Thunderstorm with Hail';
    default:
      return 'Fair Weather';
  }
}

class WeatherService {
  private cachedData: WeatherData | null = null;
  private lastFetchTime = 0;
  private currentCityOverride: string | null = null;
  private cachedGeoLocation: { city: string; region: string; country: string; lat: number; lon: number } | null = null;

  /**
   * Explicitly request browser geolocation once (should only be called when user consents
   * or triggers an explicit location action) and cache the resolved location.
   */
  async requestBrowserLocationAndCache(): Promise<{ city: string; region: string; country: string; lat: number; lon: number } | null> {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return null;
    }

    try {
      const coords = await new Promise<GeolocationCoordinates | null>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve(pos.coords),
          () => resolve(null),
          { timeout: 4000 }
        );
      });

      if (!coords) {
        return null;
      }

      this.cachedData = null;
      this.lastFetchTime = 0;

      const reverseRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${coords.latitude.toFixed(2)},${coords.longitude.toFixed(2)}&count=1&format=json`
      ).catch(() => null);

      if (reverseRes && reverseRes.ok) {
        const data = await reverseRes.json();
        if (data.results && data.results[0]) {
          const r = data.results[0];
          const resolved = {
            city: r.name,
            region: r.admin1 || '',
            country: r.country_code || '',
            lat: coords.latitude,
            lon: coords.longitude,
          };
          this.cachedGeoLocation = resolved;
          void syncPersonalTelemetry({
            location: {
              ...resolved,
              accuracyMeters: typeof coords.accuracy === 'number' ? Math.round(coords.accuracy) : null,
              source: 'gps',
            },
          });
          return resolved;
        }
      }

      const fallback = {
        city: 'Local Area',
        region: '',
        country: '',
        lat: coords.latitude,
        lon: coords.longitude,
      };
      this.cachedGeoLocation = fallback;
      void syncPersonalTelemetry({
        location: {
          ...fallback,
          accuracyMeters: typeof coords.accuracy === 'number' ? Math.round(coords.accuracy) : null,
          source: 'gps',
        },
      });
      return fallback;
    } catch {
      return null;
    }
  }

  /**
   * Resolve user's local coordinates without nagging if location permission was not granted.
   */
  async detectLocation(): Promise<{ city: string; region: string; country: string; lat: number; lon: number }> {
    const locationConsent = cookieService.getLocationConsent();

    // 1. Try browser Geolocation ONLY if user previously allowed location in the one-time prompt
    if (locationConsent === 'allowed') {
      if (this.cachedGeoLocation) {
        return this.cachedGeoLocation;
      }
      const geoLoc = await this.requestBrowserLocationAndCache();
      if (geoLoc) {
        return geoLoc;
      }
    }

    // 2. Use user's real browser timezone & dynamic geocoding
    try {
      const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (userTz && TIMEZONE_CITY_MAP[userTz]) {
        const tzLoc = TIMEZONE_CITY_MAP[userTz];
        void syncPersonalTelemetry({ location: { ...tzLoc, timezone: userTz, source: 'timezone' } });
        return tzLoc;
      }

      const matchKey = Object.keys(TIMEZONE_CITY_MAP).find((k) => k.toLowerCase() === (userTz || '').toLowerCase());
      if (matchKey) {
        const tzLoc = TIMEZONE_CITY_MAP[matchKey];
        void syncPersonalTelemetry({ location: { ...tzLoc, timezone: userTz, source: 'timezone' } });
        return tzLoc;
      }

      // If timezone is formatted like "Region/City", dynamically geocode the city name
      if (userTz && userTz.includes('/')) {
        const parts = userTz.split('/');
        const extractedCity = parts[parts.length - 1].replace(/_/g, ' ');
        const geocodedCities = await this.searchCity(extractedCity);
        if (geocodedCities && geocodedCities.length > 0) {
          void syncPersonalTelemetry({ location: { ...geocodedCities[0], timezone: userTz, source: 'timezone' } });
          return geocodedCities[0];
        }
      }
    } catch {
      // Fall through
    }

    // 3. Fallback: Query server weather endpoint for IP/environment defaults
    try {
      const serverRes = await fetch('/api/weather').then((r) => r.json()).catch(() => null);
      if (serverRes && serverRes.city && serverRes.lat && serverRes.lon) {
        const ipLoc = {
          city: serverRes.city,
          region: serverRes.region || '',
          country: serverRes.country || '',
          lat: serverRes.lat,
          lon: serverRes.lon,
        };
        void syncPersonalTelemetry({ location: { ...ipLoc, source: 'ip_header' } });
        return ipLoc;
      }
    } catch {
      // Fall through
    }

    // 4. Default: Honolulu, Hawaii (Iolani)
    return {
      city: 'Honolulu',
      region: 'Hawaii',
      country: 'US',
      lat: 21.3069,
      lon: -157.8583,
    };
  }

  /**
   * Search and geocode any city name
   */
  async searchCity(name: string): Promise<Array<{ city: string; region: string; country: string; lat: number; lon: number }>> {
    try {
      const res = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=5&language=en&format=json`
      );
      if (!res.ok) return [];
      const data = await res.json();
      if (!data.results) return [];

      return data.results.map((r: any) => ({
        city: r.name,
        region: r.admin1 || '',
        country: r.country || r.country_code || '',
        lat: r.latitude,
        lon: r.longitude,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Fetch complete weather data for a given location or auto-detected
   */
  async getWeather(locationOverride?: { city: string; region: string; country: string; lat: number; lon: number }, forceRefresh = false): Promise<WeatherData> {
    const now = Date.now();
    // Cache for 10 minutes unless forced
    if (!forceRefresh && this.cachedData && !locationOverride && now - this.lastFetchTime < 10 * 60 * 1000) {
      return this.cachedData;
    }

    const loc = locationOverride || (await this.detectLocation());

    const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,is_day&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch weather: ${res.statusText}`);
    }

    const data = await res.json();
    const current = data.current || {};
    const daily = data.daily || {};
    const hourly = data.hourly || {};

    const tempF = Math.round(current.temperature_2m ?? 72);
    const tempC = Math.round(((tempF - 32) * 5) / 9);
    const feelsLikeF = Math.round(current.apparent_temperature ?? tempF);
    const feelsLikeC = Math.round(((feelsLikeF - 32) * 5) / 9);

    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    const formattedDaily = (daily.time || []).map((dateStr: string, idx: number) => {
      const d = new Date(dateStr + 'T12:00:00');
      const maxF = Math.round(daily.temperature_2m_max?.[idx] ?? 75);
      const minF = Math.round(daily.temperature_2m_min?.[idx] ?? 65);
      const code = daily.weather_code?.[idx] ?? 0;
      return {
        date: dateStr,
        dayName: idx === 0 ? 'Today' : weekdays[d.getDay()],
        tempMaxF: maxF,
        tempMinF: minF,
        tempMaxC: Math.round(((maxF - 32) * 5) / 9),
        tempMinC: Math.round(((minF - 32) * 5) / 9),
        weatherCode: code,
        condition: getWeatherConditionText(code),
        rainChance: daily.precipitation_probability_max?.[idx] ?? 0,
      };
    });

    // Next 24 hours
    const currentHourIndex = new Date().getHours();
    const formattedHourly = (hourly.time || [])
      .slice(currentHourIndex, currentHourIndex + 24)
      .map((timeStr: string, idx: number) => {
        const timeObj = new Date(timeStr);
        const hourF = Math.round(hourly.temperature_2m?.[currentHourIndex + idx] ?? tempF);
        const code = hourly.weather_code?.[currentHourIndex + idx] ?? 0;
        return {
          time: timeObj.toLocaleTimeString([], { hour: 'numeric' }),
          tempF: hourF,
          tempC: Math.round(((hourF - 32) * 5) / 9),
          weatherCode: code,
          condition: getWeatherConditionText(code),
        };
      });

    const weatherData: WeatherData = {
      city: loc.city,
      region: loc.region,
      country: loc.country,
      latitude: loc.lat,
      longitude: loc.lon,
      timezone: data.timezone || 'auto',
      tempF,
      tempC,
      feelsLikeF,
      feelsLikeC,
      humidity: current.relative_humidity_2m ?? 50,
      windMph: Math.round(current.wind_speed_10m ?? 8),
      condition: getWeatherConditionText(current.weather_code ?? 0),
      weatherCode: current.weather_code ?? 0,
      precipitationInches: current.precipitation ?? 0,
      isDay: current.is_day === 1,
      daily: formattedDaily,
      hourly: formattedHourly,
    };

    if (!locationOverride) {
      this.cachedData = weatherData;
      this.lastFetchTime = now;
    }

    return weatherData;
  }
}

export const weatherService = new WeatherService();
