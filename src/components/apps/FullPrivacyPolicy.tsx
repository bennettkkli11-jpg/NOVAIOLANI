import React from 'react';
import { Shield, Lock, Cookie, MapPin, Database, Mail, Globe, Clock, UserCheck, Network } from 'lucide-react';
import {
  LEGAL_REDIRECT_EMAIL,
  COOKIES_CONSENT_COOKIE_KEY,
  LOCATION_CONSENT_COOKIE_KEY,
  USERNAME_COOKIE_KEY,
  WELCOME_COOKIE_KEY,
  SEARCH_ENGINE_COOKIE_KEY,
  BROWSER_SECURITY_COOKIE_KEY,
  IDENTITY_COOKIE_KEY,
} from '../../services/cookieService';

const COOKIE_INVENTORY = [
  {
    name: COOKIES_CONSENT_COOKIE_KEY,
    purpose: 'Records your one-time cookie notice response ("allowed" or "declined") so the banner never reappears.',
    duration: '10 years',
    category: 'Essential / Consent',
  },
  {
    name: LOCATION_CONSENT_COOKIE_KEY,
    purpose: 'Records your one-time location prompt decision ("allowed" or "denied") so location access is only requested once.',
    duration: '10 years',
    category: 'Consent / Functional',
  },
  {
    name: USERNAME_COOKIE_KEY,
    purpose: 'Stores your permanently locked one-time personal username.',
    duration: '10 years',
    category: 'Essential / Identity',
  },
  {
    name: IDENTITY_COOKIE_KEY,
    purpose: 'Holds messaging client identifier and handle metadata.',
    duration: '10 years',
    category: 'Functional',
  },
  {
    name: WELCOME_COOKIE_KEY,
    purpose: 'Tracks whether the first-boot Welcome document has been shown.',
    duration: '1 year',
    category: 'Functional',
  },
  {
    name: SEARCH_ENGINE_COOKIE_KEY,
    purpose: 'Stores your selected default web search engine preference.',
    duration: '1 year',
    category: 'Preferences',
  },
  {
    name: BROWSER_SECURITY_COOKIE_KEY,
    purpose: 'Saves Stealth Mode, Tab Cloak, HTTPS strictness, and tunnel isolation settings.',
    duration: '1 year',
    category: 'Security / Preferences',
  },
  {
    name: 'novaos_share_owner_token_v1',
    purpose: 'Anonymous local ownership token allowing you to manage or delete your own Nova Share uploads without exposing your name.',
    duration: 'Persistent (localStorage)',
    category: 'Essential / Functional',
  },
];

export const FullPrivacyPolicy: React.FC = () => {
  return (
    <section
      aria-labelledby="novaos-full-privacy-policy-heading"
      className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-5 text-xs text-slate-300 leading-relaxed"
    >
      {/* Policy Header */}
      <div className="border-b border-slate-800 pb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400 shrink-0" />
            <h4
              id="novaos-full-privacy-policy-heading"
              className="text-sm font-bold text-white uppercase tracking-wider"
            >
              Full Privacy Policy
            </h4>
          </div>
          <p className="text-[11px] text-slate-400">
            NovaOS Web Workstation · Effective Date: <span className="text-slate-200 font-medium">November 16, 2026</span> · Last Updated:{' '}
            <span className="text-slate-200 font-medium">December 6, 2026</span>
          </p>
        </div>
        <a
          href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS Privacy Policy Inquiry]')}`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 hover:border-sky-500/70 text-[11px] font-mono text-sky-300 transition-colors"
        >
          <Mail className="w-3.5 h-3.5 shrink-0" />
          <span>{LEGAL_REDIRECT_EMAIL}</span>
        </a>
      </div>

      {/* Executive Privacy Summary */}
      <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800/90 text-[11px] text-slate-300 space-y-1.5">
        <div className="font-semibold text-white">Summary of Our Privacy Commitments</div>
        <p className="text-slate-400">
          This Privacy Policy explains how NovaOS collects, processes, stores, and protects information when you use the NovaOS desktop environment, Nova Messages, Nova Share Vault, WeatherCast, Nova Surf Browser, and integrated support tools. We do <strong className="text-slate-200">not</strong> sell personal data, operate advertising networks, attach creator names to public Nova Share uploads, or repeatedly prompt you after you set cookie or location preferences once.
        </p>
      </div>

      {/* 1. Data Controller & Scope */}
      <div className="space-y-1.5">
        <h5 className="text-xs font-bold text-white flex items-center gap-1.5">
          <UserCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span>2.1 Scope &amp; Data Controller</span>
        </h5>
        <p className="text-[11px] text-slate-400">
          NovaOS operates as a browser-native workstation combining local client-side storage with optional cloud persistence and messaging features. All privacy inquiries, data subject requests, consent revocations, and policy questions are handled by the NovaOS legal/privacy contact at{' '}
          <a
            href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS Privacy Request]')}`}
            className="text-sky-300 underline font-mono"
          >
            {LEGAL_REDIRECT_EMAIL}
          </a>
          .
        </p>
      </div>

      {/* 2. Information We Collect */}
      <div className="space-y-2">
        <h5 className="text-xs font-bold text-white flex items-center gap-1.5">
          <Database className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>2.2 Information We Collect &amp; Process</span>
        </h5>
        <ul className="list-disc pl-5 space-y-1.5 text-[11px] text-slate-400">
          <li>
            <strong className="text-slate-200">Account &amp; One-Time Username Data:</strong> You choose a personal username once during initial setup, locked via cookie (<span className="font-mono text-slate-300">{USERNAME_COOKIE_KEY}</span>) and server identity validation so usernames cannot be swapped arbitrarily.
          </li>
          <li>
            <strong className="text-slate-200">One-Time Cookie &amp; Location Consent Choices:</strong> Your decision on the cookie notice (<span className="font-mono text-slate-300">{COOKIES_CONSENT_COOKIE_KEY}</span>) and location prompt (<span className="font-mono text-slate-300">{LOCATION_CONSENT_COOKIE_KEY}</span>) is persisted locally so neither message asks you repeatedly.
          </li>
          <li>
            <strong className="text-slate-200">Precise or Approximate Location (Optional):</strong> Only if you click &ldquo;Allow Location&rdquo; on the one-time location prompt (or click Use My Location in WeatherCast) will NovaOS access browser Geolocation coordinates (<span className="font-mono">latitude</span>/<span className="font-mono">longitude</span>) strictly to resolve your local city and display real-time weather. If you decline, coordinates are never collected and WeatherCast uses browser timezone mapping or manual city search instead.
          </li>
          <li>
            <strong className="text-slate-200">Nova Share Vault Files (Open Global Vault &amp; Anonymous Attribution):</strong> Any NovaOS user—including Guests and users who are not signed into Google—may upload, view, and share global Vault files without publishing uploader or creator names. Uploaded metadata and chunked payloads persist in Cloud Firestore under an anonymous owner token hash; signing in with Google is optional and links cross-device UID ownership.
          </li>
          <li>
            <strong className="text-slate-200">IP Addresses &amp; Network Metadata:</strong> Our backend servers process connecting client IP addresses (including <span className="font-mono text-slate-300">X-Forwarded-For</span>, <span className="font-mono text-slate-300">X-Real-IP</span>, <span className="font-mono text-slate-300">CF-Connecting-IP</span>, and TCP socket addresses) strictly for security, moderation enforcement, rate-limiting, Admin Web Traffic logs, and browser transport routing as detailed in Section 2.9.
          </li>
          <li>
            <strong className="text-slate-200">Messaging &amp; Support Submissions:</strong> Messages posted in Nova Messages channels or direct messages, as well as tickets submitted through the Support &amp; Contact Form in this Legal tab, are processed so recipients or administrators can view and respond to them.
          </li>
          <li>
            <strong className="text-slate-200">Local Workspace Documents &amp; Preferences:</strong> Documents created in Writer, Slides, Sheets, Paint, Notes, and CodeCraft IDE, along with wallpaper, theme, and sound settings, reside in your browser&apos;s storage unless explicitly exported or shared.
          </li>
        </ul>
      </div>

      {/* 3. How We Use Information */}
      <div className="space-y-1.5">
        <h5 className="text-xs font-bold text-white flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>2.3 How We Use Collected Information</span>
        </h5>
        <ul className="list-disc pl-5 space-y-1 text-[11px] text-slate-400">
          <li>Operate core NovaOS applications, preserve your chosen identity, and remember interface &amp; security preferences.</li>
          <li>Deliver real-time local forecasts in WeatherCast without nagging prompts after your one-time location decision.</li>
          <li>Persist global public Nova Share files in Cloud Firestore for all users, enforce anonymous token ownership, and keep optional account-bound preferences synced.</li>
          <li>Process client IP addresses solely for security, abuse/moderation enforcement, rate-limiting, Administrator audit review, and Nova Surf transport routing.</li>
          <li>Respond to legal notices, privacy requests, DMCA takedowns, and support inquiries sent via the Legal Contact Form or <span className="font-mono text-slate-300">{LEGAL_REDIRECT_EMAIL}</span>.</li>
          <li>Maintain system security, enforce rate/payload limits, and moderate illegal or abusive material.</li>
        </ul>
      </div>

      {/* 4. Cookies & Browser Storage Inventory */}
      <div className="space-y-2">
        <h5 className="text-xs font-bold text-white flex items-center gap-1.5">
          <Cookie className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>2.4 Cookies &amp; Local Browser Storage Inventory</span>
        </h5>
        <p className="text-[11px] text-slate-400">
          Choosing &ldquo;Essential Only&rdquo; still saves minimal functional state required to remember that you dismissed the notice so you are not prompted repeatedly. Below is the complete inventory of cookies and persistent keys used by NovaOS:
        </p>
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="bg-slate-950 text-slate-300 border-b border-slate-800">
                <th className="py-2 px-3 font-semibold">Key / Cookie Name</th>
                <th className="py-2 px-3 font-semibold">Category</th>
                <th className="py-2 px-3 font-semibold">Purpose</th>
                <th className="py-2 px-3 font-semibold">Retention</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-slate-950/40 text-slate-400">
              {COOKIE_INVENTORY.map((item) => (
                <tr key={item.name}>
                  <td className="py-2 px-3 font-mono text-slate-200 align-top whitespace-nowrap">{item.name}</td>
                  <td className="py-2 px-3 align-top whitespace-nowrap text-slate-300">{item.category}</td>
                  <td className="py-2 px-3 align-top">{item.purpose}</td>
                  <td className="py-2 px-3 align-top whitespace-nowrap">{item.duration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Third-Party Services & Disclosures */}
      <div className="space-y-1.5">
        <h5 className="text-xs font-bold text-white flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span>2.5 Third-Party Sub-Processors &amp; External APIs</span>
        </h5>
        <ul className="list-disc pl-5 space-y-1 text-[11px] text-slate-400">
          <li>
            <strong className="text-slate-200">Google Firebase (Auth &amp; Cloud Firestore):</strong> Nova Share Vault persists uploaded global files and metadata in Cloud Firestore under strict security rules so shared files remain accessible across sessions without requiring Google Sign-In. Optional Google Sign-In links verified UID ownership.
          </li>
          <li>
            <strong className="text-slate-200">Open-Meteo Weather &amp; Geocoding APIs:</strong> Receives searched city names or consented coordinates solely to return weather conditions and 7-day forecasts.
          </li>
          <li>
            <strong className="text-slate-200">Legal Disclosures:</strong> We do not sell user data. Information may only be disclosed if strictly required by applicable law, valid legal process, or to investigate critical security abuse.
          </li>
        </ul>
      </div>

      {/* 6. Data Retention & Automated Purges */}
      <div className="space-y-1.5">
        <h5 className="text-xs font-bold text-white flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span>2.6 Data Retention &amp; Scheduled Deletions</span>
        </h5>
        <ul className="list-disc pl-5 space-y-1 text-[11px] text-slate-400">
          <li>
            <strong className="text-slate-200">12:00 AM HST Daily Message Purge:</strong> All Nova Messages channel and direct-message contents are automatically deleted every day at 12:00 AM Hawaii Standard Time (preserving thread headers only).
          </li>
          <li>
            <strong className="text-slate-200">Nova Share 3-Week Default Retention:</strong> Shared files are persisted in Cloud Firestore and automatically deleted only after <strong className="text-slate-200">3 weeks (21 days / 504 hours)</strong> by default. System Administrators may adjust this global or per-file retention period via the Admin Dashboard.
          </li>
          <li>
            <strong className="text-slate-200">Consent &amp; Preference Cookies:</strong> Stored for up to 10 years or until cleared by you via browser site-data settings.
          </li>
        </ul>
      </div>

      {/* 7. Security & Privacy Controls */}
      <div className="space-y-1.5">
        <h5 className="text-xs font-bold text-white flex items-center gap-1.5">
          <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>2.7 Security Safeguards</span>
        </h5>
        <p className="text-[11px] text-slate-400">
          NovaOS incorporates WebCrypto encryption options (ECDH P-521, AES-256-GCM, HMAC-SHA-512), HTTPS enforcement, WebRTC/tracker stripping when Stealth Browsing is active, instant Panic Wipe/Cover (<span className="font-mono">Shift+Esc</span>), and strict Firebase Firestore Security Rules validating authenticated identity and payload bounds. No transmission or storage system is 100% immune to risk; please avoid uploading sensitive personal credentials to public vaults.
        </p>
      </div>

      {/* 8. Your Rights & How to Exercise Them */}
      <div className="space-y-1.5">
        <h5 className="text-xs font-bold text-white flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>2.8 Your Privacy Rights, Location Revocation &amp; Children&apos;s Privacy</span>
        </h5>
        <ul className="list-disc pl-5 space-y-1 text-[11px] text-slate-400">
          <li>
            <strong className="text-slate-200">Access, Deletion &amp; Portability:</strong> You may delete your shared Nova Share files directly using your local owner token or request deletion of support tickets, identity records, or Firestore entries by emailing{' '}
            <a
              href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS Data Access / Deletion Request]')}`}
              className="text-sky-300 underline font-mono"
            >
              {LEGAL_REDIRECT_EMAIL}
            </a>{' '}
            or using the Contact Form in this Legal tab.
          </li>
          <li>
            <strong className="text-slate-200">Withdrawing Consent:</strong> You can revoke cookie or browser geolocation permissions at any time in your browser&apos;s site-permissions settings and clear site storage to reset local preferences.
          </li>
          <li>
            <strong className="text-slate-200">Children&apos;s Privacy:</strong> NovaOS is not directed to children under 13 (or the minimum age of digital consent in your jurisdiction) without verifiable parental consent. If you believe a child has submitted personal data, contact <span className="font-mono text-slate-300">{LEGAL_REDIRECT_EMAIL}</span> for prompt removal.
          </li>
          <li>
            <strong className="text-slate-200">Policy Updates:</strong> Material updates to this Privacy Policy will be published directly on this Legal tab with an updated &ldquo;Last Updated&rdquo; date.
          </li>
        </ul>
      </div>

      {/* 9. IP Addresses, Proxy Routing & Network Audit Logs */}
      <div className="space-y-1.5">
        <h5 className="text-xs font-bold text-white flex items-center gap-1.5">
          <Network className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>2.9 IP Addresses, Proxy Routing &amp; Network Audit Logs</span>
        </h5>
        <ul className="list-disc pl-5 space-y-1 text-[11px] text-slate-400">
          <li>
            <strong className="text-slate-200">IP Collection &amp; Header Extraction:</strong> When you connect to NovaOS APIs or web-browsing transports, our server reads your connecting network IP address via standard proxy and transport headers (<span className="font-mono text-slate-300">X-Forwarded-For</span>, <span className="font-mono text-slate-300">X-Real-IP</span>, <span className="font-mono text-slate-300">CF-Connecting-IP</span>, or direct TCP socket address).
          </li>
          <li>
            <strong className="text-slate-200">Strict Operational Purposes:</strong> IP addresses are processed exclusively to (a) detect spam, brute-force attempts, and policy violations; (b) enforce moderation blocks, unblocks, and rate limits across Nova Messages, Global Suggestions, Support Tickets, and Nova Share; (c) record day-sorted Administrator Web Traffic audit entries inside the restricted Admin Dashboard; and (d) protect server integrity.
          </li>
          <li>
            <strong className="text-slate-200">Browser Transports (512-Bit E2EE, CF CORS Proxy, Chromium &amp; Direct Iframe):</strong> When using server-backed or Cloud Function relays in Nova Surf, your IP terminates at our proxy relay so upstream destination websites see the relay server rather than your client IP. In Direct Iframe mode, your browser connects directly to the third-party site, which receives your IP under that site&apos;s own privacy policy.
          </li>
          <li>
            <strong className="text-slate-200">Restricted Access, Non-Sale &amp; Retention:</strong> IP logs are never sold, rented, or used for advertising profiling, are hidden from standard users and anonymous Nova Share listings, and are accessible only to verified System Administrators for security auditing and support appeal verification.
          </li>
          <li>
            <strong className="text-slate-200">IP Log Inquiries &amp; Deletion Requests:</strong> You may request information about or erasure of stored IP-linked moderation or traffic logs by contacting{' '}
            <a
              href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS IP Privacy / Log Erasure Request]')}`}
              className="text-sky-300 underline font-mono"
            >
              {LEGAL_REDIRECT_EMAIL}
            </a>
            .
          </li>
        </ul>
      </div>

      <div className="pt-3 border-t border-slate-800 text-[10px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-rose-300">
          © 2026 NovaOS · ALL RIGHTS RESERVED
        </span>
        <span>
          Unauthorized copying, cloning, or unpermitted use of NovaOS is strictly prohibited and subject to legal penalties.
        </span>
      </div>
    </section>
  );
};
