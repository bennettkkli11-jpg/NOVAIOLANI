import React from 'react';
import { Cookie, MapPin, ShieldCheck, Scale, X } from 'lucide-react';
import {
  CookiesConsentDecision,
  LocationConsentDecision,
} from '../../services/cookieService';

interface PermissionPromptsProps {
  showCookiesPrompt: boolean;
  showLocationPrompt: boolean;
  isBlockingOverlay: boolean;
  onRespondCookies: (decision: CookiesConsentDecision) => void;
  onRespondLocation: (decision: LocationConsentDecision) => void;
  onOpenPrivacyPolicy: () => void;
}

export const PermissionPrompts: React.FC<PermissionPromptsProps> = ({
  showCookiesPrompt,
  showLocationPrompt,
  isBlockingOverlay,
  onRespondCookies,
  onRespondLocation,
  onOpenPrivacyPolicy,
}) => {
  if (showCookiesPrompt) {
    if (isBlockingOverlay) {
      return (
        <div
          className="fixed inset-0 z-[125] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="novaos-cookies-title"
        >
          <div className="w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <Cookie className="w-6 h-6" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2 id="novaos-cookies-title" className="text-base font-bold text-white">
                  Allow Cookies in NovaOS
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  NovaOS uses cookies and browser storage to lock your one-time username, remember privacy and theme preferences, and keep your session working smoothly. You will only see this message once.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3.5 py-2.5 text-[11px] text-slate-400 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Zero advertising trackers or third-party ad profiling.</span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => onRespondCookies('declined')}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors"
              >
                Essential Only
              </button>
              <button
                type="button"
                onClick={() => onRespondCookies('allowed')}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition-colors shadow-lg shadow-sky-950/40"
              >
                Allow Cookies
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        className="fixed bottom-16 right-5 z-[115] w-[380px] max-w-[calc(100vw-2rem)] bg-slate-900/95 backdrop-blur-xl border border-slate-700/80 rounded-2xl shadow-2xl p-4 space-y-3"
        role="dialog"
        aria-labelledby="novaos-cookies-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Cookie className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h3 id="novaos-cookies-title" className="text-sm font-bold text-white">
                Allow Cookies
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                NovaOS uses cookies to remember your username, appearance settings, and privacy preferences. This notice appears once.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onRespondCookies('declined')}
            aria-label="Dismiss cookies notice"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onOpenPrivacyPolicy}
            className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 underline underline-offset-2"
          >
            <Scale className="w-3 h-3 shrink-0" />
            <span>Privacy Policy</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onRespondCookies('declined')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition-colors"
            >
              Essential Only
            </button>
            <button
              type="button"
              onClick={() => onRespondCookies('allowed')}
              className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors"
            >
              Allow Cookies
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (showLocationPrompt) {
    return (
      <div
        className="fixed bottom-16 right-5 z-[115] w-[380px] max-w-[calc(100vw-2rem)] bg-slate-900/95 backdrop-blur-xl border border-slate-700/80 rounded-2xl shadow-2xl p-4 space-y-3"
        role="dialog"
        aria-labelledby="novaos-location-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h3 id="novaos-location-title" className="text-sm font-bold text-white">
                Allow Location Access?
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Allow NovaOS to use your approximate location for accurate local forecasts in WeatherCast. If declined, NovaOS falls back to timezone estimation. You will only be asked once.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onRespondLocation('denied')}
            aria-label="Decline location access"
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onOpenPrivacyPolicy}
            className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 underline underline-offset-2"
          >
            <Scale className="w-3 h-3 shrink-0" />
            <span>Privacy Policy</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onRespondLocation('denied')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium transition-colors"
            >
              Don&apos;t Allow
            </button>
            <button
              type="button"
              onClick={() => onRespondLocation('allowed')}
              className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition-colors"
            >
              Allow Location
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
