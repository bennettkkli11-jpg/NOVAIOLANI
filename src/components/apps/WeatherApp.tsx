import React, { useState, useEffect } from 'react';
import {
  CloudSun,
  Sun,
  Cloud,
  CloudRain,
  CloudLightning,
  CloudSnow,
  Wind,
  Droplets,
  Thermometer,
  Compass,
  MapPin,
  Search,
  RotateCw,
  Eye,
  Navigation,
} from 'lucide-react';
import { weatherService, WeatherData } from '../../services/weatherService';
import { cookieService } from '../../services/cookieService';
import { sound } from '../../services/sound';

interface WeatherAppProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

export const WeatherApp: React.FC<WeatherAppProps> = ({ onNotify }) => {
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(true);
  const [unit, setUnit] = useState<'F' | 'C'>('F');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    Array<{ city: string; region: string; country: string; lat: number; lon: number }>
  >([]);
  const [isSearching, setIsSearching] = useState(false);

  const loadWeather = async (loc?: { city: string; region: string; country: string; lat: number; lon: number }) => {
    setLoading(true);
    try {
      const data = await weatherService.getWeather(loc, true);
      setWeather(data);
    } catch (err: any) {
      onNotify?.(`Weather error: ${err.message}`, 'info');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWeather();
  }, []);

  const handleCitySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    try {
      const results = await weatherService.searchCity(searchQuery.trim());
      setSearchResults(results);
      if (results.length === 0) {
        onNotify?.(`No city matches for "${searchQuery}"`, 'info');
      }
    } catch {
      onNotify?.('Error searching city', 'info');
    } finally {
      setIsSearching(false);
    }
  };

  const selectCity = (cityLoc: { city: string; region: string; country: string; lat: number; lon: number }) => {
    sound.playClick();
    setSearchResults([]);
    setSearchQuery('');
    loadWeather(cityLoc);
    onNotify?.(`Loaded weather for ${cityLoc.city}`, 'success');
  };

  const detectGps = async () => {
    sound.playClick();
    const consent = cookieService.getLocationConsent();
    if (consent === 'denied') {
      onNotify?.('Location access was declined. Using timezone forecast or city search.', 'info');
      loadWeather();
      return;
    }
    if (consent === null) {
      cookieService.setLocationConsent('allowed');
    }
    onNotify?.('Detecting location...', 'info');
    try {
      const geoLoc = await weatherService.requestBrowserLocationAndCache();
      if (geoLoc) {
        loadWeather(geoLoc);
        return;
      }
      const loc = await weatherService.detectLocation();
      loadWeather(loc);
    } catch {
      loadWeather();
    }
  };

  const getWeatherIcon = (code: number, className = 'w-6 h-6') => {
    if (code === 0) return <Sun className={`${className} text-amber-400`} />;
    if (code === 1 || code === 2) return <CloudSun className={`${className} text-amber-300`} />;
    if (code === 3 || code === 45 || code === 48) return <Cloud className={`${className} text-slate-400`} />;
    if (code >= 51 && code <= 65) return <CloudRain className={`${className} text-blue-400`} />;
    if (code >= 71 && code <= 77) return <CloudSnow className={`${className} text-cyan-200`} />;
    if (code >= 80 && code <= 82) return <CloudRain className={`${className} text-blue-400`} />;
    if (code >= 95) return <CloudLightning className={`${className} text-amber-500`} />;
    return <CloudSun className={`${className} text-amber-400`} />;
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 select-none overflow-y-auto">
      {/* Top Header & Search Bar */}
      <div className="p-4 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
            <CloudSun className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white tracking-tight">WeatherCast</h2>
            <div className="flex items-center gap-1 text-[11px] text-slate-400">
              <MapPin className="w-3 h-3 text-cyan-400" />
              <span>{weather ? `${weather.city}${weather.region ? `, ${weather.region}` : ''}` : 'Detecting...'}</span>
            </div>
          </div>
        </div>

        {/* Search City Input */}
        <form onSubmit={handleCitySearch} className="flex-1 max-w-sm relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search city (e.g. Honolulu, Tokyo, London)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 pl-8 pr-16 py-1.5 rounded-lg text-xs text-slate-200 outline-none"
          />
          <button
            type="submit"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2.5 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] font-medium"
          >
            Find
          </button>
        </form>

        {/* Controls: GPS Detect, Refresh, °F/°C Toggle */}
        <div className="flex items-center gap-2">
          <button
            onClick={detectGps}
            title="Use My Location"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-400 transition-colors"
          >
            <Navigation className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => loadWeather()}
            title="Refresh"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
          >
            <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
          <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-xs font-mono">
            <button
              onClick={() => setUnit('F')}
              className={`px-2 py-0.5 rounded ${unit === 'F' ? 'bg-cyan-600 text-white font-bold' : 'text-slate-400'}`}
            >
              °F
            </button>
            <button
              onClick={() => setUnit('C')}
              className={`px-2 py-0.5 rounded ${unit === 'C' ? 'bg-cyan-600 text-white font-bold' : 'text-slate-400'}`}
            >
              °C
            </button>
          </div>
        </div>
      </div>

      {/* City Search Results Popup */}
      {searchResults.length > 0 && (
        <div className="p-3 bg-slate-900/95 border-b border-slate-800 flex flex-wrap gap-2">
          <span className="text-xs text-slate-400 self-center">Matches:</span>
          {searchResults.map((r, i) => (
            <button
              key={i}
              onClick={() => selectCity(r)}
              className="px-2.5 py-1 bg-slate-800 hover:bg-cyan-950 hover:border-cyan-700 border border-slate-700 rounded-md text-xs text-slate-200 transition-colors"
            >
              {r.city}, {r.region || r.country}
            </button>
          ))}
          <button
            onClick={() => setSearchResults([])}
            className="text-xs text-slate-500 hover:text-slate-300 ml-auto"
          >
            Close
          </button>
        </div>
      )}

      {/* Main Weather Display */}
      {loading && !weather ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-slate-400 text-xs">
          <RotateCw className="w-8 h-8 animate-spin text-cyan-400 mb-3" />
          <span>Syncing real-time satellite & meteorological data...</span>
        </div>
      ) : weather ? (
        <div className="p-6 max-w-4xl mx-auto w-full space-y-6">
          {/* Main Hero Card */}
          <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-cyan-950/40 border border-slate-800 rounded-2xl p-6 shadow-xl relative overflow-hidden">
            <div className="flex items-center justify-between relative z-10">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <MapPin className="w-4 h-4 text-cyan-400" />
                  <h1 className="text-2xl font-extrabold text-white tracking-tight">
                    {weather.city}
                    {weather.region && <span className="text-slate-400 font-normal text-lg">, {weather.region}</span>}
                  </h1>
                </div>
                <div className="text-sm font-medium text-cyan-300 mb-4">{weather.condition}</div>
                <div className="flex items-baseline gap-2">
                  <span className="text-6xl font-black font-mono tracking-tight text-white">
                    {unit === 'F' ? `${weather.tempF}°` : `${weather.tempC}°`}
                  </span>
                  <span className="text-sm text-slate-400 font-mono">
                    Feels like {unit === 'F' ? `${weather.feelsLikeF}°F` : `${weather.feelsLikeC}°C`}
                  </span>
                </div>
              </div>

              {/* Large Current Weather Graphic */}
              <div className="flex flex-col items-end">
                {getWeatherIcon(weather.weatherCode, 'w-20 h-20')}
                <span className="text-xs text-slate-400 font-mono mt-2">
                  H: {unit === 'F' ? `${weather.daily[0]?.tempMaxF}°` : `${weather.daily[0]?.tempMaxC}°`} · L:{' '}
                  {unit === 'F' ? `${weather.daily[0]?.tempMinF}°` : `${weather.daily[0]?.tempMinC}°`}
                </span>
              </div>
            </div>

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-4 gap-4 mt-6 pt-5 border-t border-slate-800/80">
              <div className="flex items-center gap-2.5">
                <Droplets className="w-4 h-4 text-blue-400 shrink-0" />
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-medium">Humidity</div>
                  <div className="text-sm font-bold font-mono text-slate-200">{weather.humidity}%</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <Wind className="w-4 h-4 text-cyan-400 shrink-0" />
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-medium">Wind Speed</div>
                  <div className="text-sm font-bold font-mono text-slate-200">{weather.windMph} mph</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <Thermometer className="w-4 h-4 text-rose-400 shrink-0" />
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-medium">Precipitation</div>
                  <div className="text-sm font-bold font-mono text-slate-200">{weather.precipitationInches}"</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <Compass className="w-4 h-4 text-amber-400 shrink-0" />
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-medium">Timezone</div>
                  <div className="text-xs font-semibold text-slate-300 truncate max-w-[120px]">{weather.timezone}</div>
                </div>
              </div>
            </div>
          </div>

          {/* 24-Hour Hourly Forecast Slider */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Hourly Forecast</h3>
            <div className="flex gap-4 overflow-x-auto pb-2">
              {weather.hourly.map((h, idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-center justify-between p-2.5 rounded-lg bg-slate-950/60 border border-slate-800/70 min-w-[70px] text-center"
                >
                  <span className="text-[11px] text-slate-400 font-mono">{idx === 0 ? 'Now' : h.time}</span>
                  <div className="my-2">{getWeatherIcon(h.weatherCode, 'w-5 h-5')}</div>
                  <span className="text-sm font-bold font-mono text-slate-200">
                    {unit === 'F' ? `${h.tempF}°` : `${h.tempC}°`}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 7-Day Forecast Grid */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">7-Day Forecast</h3>
            <div className="divide-y divide-slate-800/60">
              {weather.daily.map((d, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="w-20 font-semibold text-slate-200">{d.dayName}</span>
                  <div className="flex items-center gap-2 w-32">
                    {getWeatherIcon(d.weatherCode, 'w-4 h-4')}
                    <span className="text-slate-400 truncate">{d.condition}</span>
                  </div>
                  {d.rainChance > 0 ? (
                    <span className="text-[11px] text-blue-400 font-mono w-16">💧 {d.rainChance}%</span>
                  ) : (
                    <span className="w-16" />
                  )}
                  <div className="flex items-center gap-3 font-mono">
                    <span className="font-bold text-slate-100">
                      {unit === 'F' ? `${d.tempMaxF}°` : `${d.tempMaxC}°`}
                    </span>
                    <span className="text-slate-500">
                      {unit === 'F' ? `${d.tempMinF}°` : `${d.tempMinC}°`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
