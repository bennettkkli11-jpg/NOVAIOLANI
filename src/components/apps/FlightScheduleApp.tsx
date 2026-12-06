import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { sound } from '../../services/sound';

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

export interface RouteEndpoint {
  iata: string;
  icao: string;
  name: string;
  city: string;
}

export type FlightPhaseCode =
  | 'FINAL'
  | 'ARR'
  | 'DEP'
  | 'GND'
  | 'TAXI'
  | 'CRZ'
  | 'EMERG';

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
  estTimestampMs?: number | null;
  seenSec: number | null;
  seenPosSec: number | null;
  rssi: number | null;
  isMilitary: boolean;
}

interface AnResponse {
  ok: boolean;
  authenticated: boolean;
  command: string;
  dateStr: string;
  airlineFilter: string | null;
  origin: AirportRecord;
  dest: AirportRecord;
  routeDistanceNm: number;
  estBlockMinutes: number;
  estBlockDuration: string;
  fetchedAt: number;
  exactMatches: NormalizedFlightEntry[];
  reverseMatches: NormalizedFlightEntry[];
  originFlights: NormalizedFlightEntry[];
  destFlights: NormalizedFlightEntry[];
}

interface BoardResponse {
  ok: boolean;
  airport: AirportRecord;
  flights: NormalizedFlightEntry[];
}

type ClockFormat = 'LOCAL' | 'UTC';

interface TerminalEntry {
  id: string;
  command?: string;
  kind: 'welcome' | 'an' | 'board' | 'lookup' | 'text' | 'error';
  text?: string;
  anData?: AnResponse;
  boardData?: BoardResponse;
  lookupTitle?: string;
  flights?: NormalizedFlightEntry[];
  showAllHubs?: boolean;
}

interface FlightScheduleAppProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

function clockNow(fmt: ClockFormat): string {
  const d = new Date();
  if (fmt === 'UTC') {
    return (
      [
        String(d.getUTCHours()).padStart(2, '0'),
        String(d.getUTCMinutes()).padStart(2, '0'),
        String(d.getUTCSeconds()).padStart(2, '0'),
      ].join(':') + 'Z'
    );
  }
  return [
    String(d.getHours()).padStart(2, '0'),
    String(d.getMinutes()).padStart(2, '0'),
    String(d.getSeconds()).padStart(2, '0'),
  ].join(':');
}

function formatScheduleClock(
  ts: number | null | undefined,
  fmt: ClockFormat,
  fallback: string
): string {
  if (!ts || !Number.isFinite(ts)) return fallback;
  const d = new Date(ts);
  if (fmt === 'UTC') {
    return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}Z`;
  }
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatFlightCode(f: NormalizedFlightEntry): string {
  const code = (f.iataFlight || f.callsign || '---').toUpperCase();
  const match = code.match(/^([A-Z]{2,3})(\d+[A-Z]?)$/);
  if (match) {
    return `${match[1].padEnd(3, ' ')} ${match[2].padEnd(5, ' ')}`;
  }
  return code.padEnd(9, ' ').slice(0, 9);
}

function formatRoutePair(f: NormalizedFlightEntry, fallbackPair: string): string {
  if (f.routeOrigin && f.routeDestination) {
    const o = (f.routeOrigin.iata || f.routeOrigin.icao || '---').slice(0, 3);
    const d = (f.routeDestination.iata || f.routeDestination.icao || '---').slice(0, 3);
    return `${o}-${d}`;
  }
  if (f.routeLabel && f.routeLabel !== '---') {
    return f.routeLabel.replace(/\s*->\s*/g, '-').slice(0, 7);
  }
  return fallbackPair;
}

function formatTerminalFlightLine(
  lineNum: number,
  f: NormalizedFlightEntry,
  dateStr: string,
  elapStr: string,
  fallbackPair: string,
  clockFmt: ClockFormat
): string {
  const ln = String(lineNum).padStart(2, ' ');
  const flt = formatFlightCode(f);
  const dt = dateStr.padEnd(5, ' ').slice(0, 5);
  const pair = formatRoutePair(f, fallbackPair).padEnd(7, ' ').slice(0, 7);
  const dep =
    f.boardBucket === 'dep' || f.phase === 'DEP'
      ? formatScheduleClock(f.estTimestampMs, clockFmt, 'LIVE ')
      : f.boardBucket === 'gnd'
        ? 'GATE '
        : 'ENRT ';
  const arr =
    f.boardBucket === 'arr' || f.phase === 'FINAL' || f.phase === 'ARR'
      ? formatScheduleClock(f.estTimestampMs, clockFmt, f.etaLabel)
      : f.etaLabel;
  const arrCol = arr.padEnd(8, ' ').slice(0, 8);
  const elap = elapStr.padEnd(5, ' ').slice(0, 5);
  const eqp = (f.aircraftType || '---').padEnd(4, ' ').slice(0, 4);
  const status = f.phase.padEnd(6, ' ').slice(0, 6);
  const carrier = f.airline.toUpperCase().slice(0, 22);

  return `${ln}  ${flt} ${dt}  ${pair}  ${dep.padEnd(5, ' ').slice(0, 5)}  ${arrCol}  ${elap}  ${eqp}  ${status} ${carrier}`;
}

export const FlightScheduleApp: React.FC<FlightScheduleAppProps> = ({ onNotify }) => {
  const [entries, setEntries] = useState<TerminalEntry[]>([
    {
      id: 'welcome',
      kind: 'welcome',
      text: [
        'AMBER FLIGHT SCHEDULE TERMINAL  ·  AMADEUS NEUTRAL AVAILABILITY (AN)',
        'FORMAT: AN<DDMMM><ORIG><DEST>   (AN = START, 15DEC = DATE, JFKLAX = ORIGIN/ARRIVAL)',
        'TYPE AN15DECJFKLAX, AN15DECHNLLAX, PHNL, FLT HAL10, CLEAR, OR HELP',
      ].join('\n'),
    },
  ]);
  const [cmdInput, setCmdInput] = useState<string>('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [cmdHistIdx, setCmdHistIdx] = useState<number>(-1);
  const [lastCommand, setLastCommand] = useState<string>('AN15DECJFKLAX');
  const [clockFmt, setClockFmt] = useState<ClockFormat>('LOCAL');
  const [crtLines, setCrtLines] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [liveClock, setLiveClock] = useState<string>(clockNow('LOCAL'));

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  useEffect(() => {
    setLiveClock(clockNow(clockFmt));
    const id = setInterval(() => setLiveClock(clockNow(clockFmt)), 1000);
    return () => clearInterval(id);
  }, [clockFmt]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries, loading]);

  const appendEntry = useCallback((entry: Omit<TerminalEntry, 'id'>) => {
    setEntries((prev) => [
      ...prev.slice(-18),
      { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
    ]);
  }, []);

  const runAnCommand = useCallback(
    async (rawCmd: string, options?: { replaceId?: string; showAllHubs?: boolean }) => {
      const upper = rawCmd.trim().toUpperCase();
      if (!upper) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setLastCommand(upper);

      try {
        const res = await fetch(`/api/flights/an?cmd=${encodeURIComponent(upper)}`, {
          signal: controller.signal,
        });
        const data = (await res.json()) as AnResponse & { error?: string };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Invalid AN command.');
        }
        setLastCommand(data.command);
        const item: TerminalEntry = {
          id: options?.replaceId || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          command: data.command,
          kind: 'an',
          anData: data,
          showAllHubs: options?.showAllHubs,
        };
        setEntries((prev) => [...prev.slice(-18), item]);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : 'Unable to fetch AN schedule.';
        appendEntry({ command: upper, kind: 'error', text: `ERROR: ${msg.toUpperCase()}` });
        onNotifyRef.current?.(msg, 'info');
      } finally {
        if (abortRef.current === controller) setLoading(false);
      }
    },
    [appendEntry]
  );

  const runBoardCommand = useCallback(
    async (airport: string, rawCmd: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setLastCommand(rawCmd);

      try {
        const res = await fetch(
          `/api/flights/board?airport=${encodeURIComponent(airport)}&radius=80&mode=all`,
          { signal: controller.signal }
        );
        const data = (await res.json()) as BoardResponse & { error?: string };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Unable to query airport schedule.');
        }
        appendEntry({ command: rawCmd, kind: 'board', boardData: data });
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : 'Unable to query airport.';
        appendEntry({ command: rawCmd, kind: 'error', text: `ERROR: ${msg.toUpperCase()}` });
      } finally {
        if (abortRef.current === controller) setLoading(false);
      }
    },
    [appendEntry]
  );

  const runCallsignCommand = useCallback(
    async (type: 'callsign' | 'reg' | 'hex' | 'type', query: string, rawCmd: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setLastCommand(rawCmd);

      try {
        const res = await fetch(
          `/api/flights/lookup?type=${encodeURIComponent(type)}&query=${encodeURIComponent(query)}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Flight lookup failed.');
        }
        appendEntry({
          command: rawCmd,
          kind: 'lookup',
          lookupTitle: `${type.toUpperCase()} ${query}`,
          flights: Array.isArray(data.flights) ? data.flights : [],
        });
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : 'Lookup error.';
        appendEntry({ command: rawCmd, kind: 'error', text: `ERROR: ${msg.toUpperCase()}` });
      } finally {
        if (abortRef.current === controller) setLoading(false);
      }
    },
    [appendEntry]
  );

  // Single initial fetch on mount — zero background polling
  useEffect(() => {
    runAnCommand('AN15DECJFKLAX');
    return () => {
      abortRef.current?.abort();
    };
  }, [runAnCommand]);

  const executeCommand = (rawInput: string) => {
    const trimmed = rawInput.trim();
    if (!trimmed) return;

    sound.playClick();
    setCmdHistory((prev) => [trimmed, ...prev.slice(0, 29)]);
    setCmdHistIdx(-1);

    const upper = trimmed.toUpperCase();
    const parts = upper.split(/\s+/);
    const head = parts[0];
    const arg = parts.slice(1).join(' ').trim();

    if (head === 'CLEAR' || head === 'CLS') {
      setEntries([]);
      return;
    }

    if (head === 'HELP' || head === '?') {
      appendEntry({
        command: upper,
        kind: 'text',
        text: [
          'AMBER FLIGHT SCHEDULE TERMINAL COMMANDS:',
          '  AN<DDMMM><ORIG><DEST>   e.g. AN15DECJFKLAX  (AN=START, 15DEC=DATE, JFKLAX=PAIR)',
          '  AN <DDMMM> <ORIG> <DEST> e.g. AN 15DEC HNL LAX   (spaced format supported)',
          '  AN<DDMMM><ORIG><DEST>/A<CARRIER>  e.g. AN15DECJFKLAX/AAA  (filter carrier)',
          '  AN<DDMMM><ORIG>          e.g. AN15DECJFK          (single airport schedule)',
          '  <AIRPORT CODE>           e.g. PHNL, KJFK, LAX     (station live schedule)',
          '  FLT <CALLSIGN>           e.g. FLT AAL117          (single flight status)',
          '  UTC / LOCAL              Switch clock display',
          '  REFRESH                  Re-run last query manually',
          '  CLEAR                    Clear terminal screen',
        ].join('\n'),
      });
      return;
    }

    if (head === 'UTC' || head === 'LOCAL') {
      setClockFmt(head);
      appendEntry({ command: upper, kind: 'text', text: `CLOCK FORMAT SET TO ${head}` });
      return;
    }

    if (head === 'REFRESH' || head === 'R') {
      executeCommand(lastCommand || 'AN15DECJFKLAX');
      return;
    }

    if (head === 'MORE' || head === 'ALL') {
      if (lastCommand.startsWith('AN')) {
        runAnCommand(lastCommand, { showAllHubs: true });
      } else {
        executeCommand(lastCommand || 'AN15DECJFKLAX');
      }
      return;
    }

    if (upper.startsWith('AN')) {
      runAnCommand(upper);
      return;
    }

    if ((head === 'FLT' || head === 'CALL') && arg) {
      runCallsignCommand('callsign', arg, upper);
      return;
    }

    if (head === 'REG' && arg) {
      runCallsignCommand('reg', arg, upper);
      return;
    }

    if (head === 'HEX' && arg) {
      runCallsignCommand('hex', arg, upper);
      return;
    }

    if (parts.length === 1 && /^[A-Z]{3,4}$/.test(head)) {
      runBoardCommand(head, head);
      return;
    }

    if (parts.length === 1 && /^[A-Z]{2,3}\d{1,5}[A-Z]?$/.test(head)) {
      runCallsignCommand('callsign', head, upper);
      return;
    }

    appendEntry({
      command: upper,
      kind: 'error',
      text: `UNKNOWN COMMAND "${upper}". EXAMPLE: AN15DECJFKLAX  (OR TYPE HELP)`,
    });
  };

  return (
    <div
      onClick={() => inputRef.current?.focus()}
      className={`relative h-full w-full flex flex-col bg-[#060400] text-[#FFB000] font-mono text-xs sm:text-[13px] select-text overflow-hidden cursor-text ${
        crtLines ? 'drop-shadow-[0_0_2px_rgba(255,176,0,0.22)]' : ''
      }`}
    >
      {crtLines && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 bg-[repeating-linear-gradient(0deg,rgba(255,176,0,0.045)_0px,rgba(255,176,0,0.045)_1px,transparent_1px,transparent_3px)]"
        />
      )}

      {/* Minimal Single-Line Terminal Top Strip */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="shrink-0 flex items-center justify-between gap-2 px-3 py-1 bg-[#0C0701] border-b border-amber-800/80 text-[11px] cursor-default"
      >
        <div className="flex items-center gap-2 min-w-0 truncate">
          <span className="font-bold tracking-wider text-[#FFB000]">AMBER GDS</span>
          <span className="text-amber-700">·</span>
          <span className="text-amber-500 truncate hidden sm:inline">
            FORMAT: AN&lt;DDMMM&gt;&lt;ORIG&gt;&lt;DEST&gt;
          </span>
          <button
            type="button"
            onClick={() => executeCommand('AN15DECJFKLAX')}
            className="text-amber-300 hover:bg-[#FFB000] hover:text-[#060400] px-1 border border-amber-800/80 whitespace-nowrap"
          >
            AN15DECJFKLAX
          </button>
          <button
            type="button"
            onClick={() => executeCommand('AN15DECJFKLHR')}
            className="text-amber-300 hover:bg-[#FFB000] hover:text-[#060400] px-1 border border-amber-800/80 whitespace-nowrap"
          >
            AN15DECJFKLHR
          </button>
          <button
            type="button"
            onClick={() => executeCommand('AN15DECHNLLAX')}
            className="text-amber-500 hover:bg-[#FFB000] hover:text-[#060400] px-1 border border-amber-900/70 whitespace-nowrap hidden md:inline"
          >
            AN15DECHNLLAX
          </button>
          <button
            type="button"
            onClick={() => executeCommand('PHNL')}
            className="text-amber-500 hover:bg-[#FFB000] hover:text-[#060400] px-1 border border-amber-900/70 whitespace-nowrap hidden md:inline"
          >
            PHNL
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
          <span className="text-amber-400">{liveClock}</span>
          <button
            type="button"
            onClick={() => setCrtLines((v) => !v)}
            className={`px-1.5 py-0.5 border text-[10px] ${
              crtLines
                ? 'border-amber-500 text-amber-200'
                : 'border-amber-900 text-amber-600'
            }`}
          >
            CRT
          </button>
          <button
            type="button"
            onClick={() => setEntries([])}
            className="px-1.5 py-0.5 border border-amber-900 text-amber-400 hover:border-amber-500 hover:text-amber-200 text-[10px]"
          >
            CLEAR
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => executeCommand(lastCommand || 'AN15DECJFKLAX')}
            className="flex items-center gap-1 px-1.5 py-0.5 border border-amber-600/80 text-amber-200 hover:bg-[#FFB000] hover:text-[#060400] text-[10px] disabled:opacity-50"
          >
            <RefreshCw className={`w-2.5 h-2.5 ${loading ? 'animate-spin' : ''}`} />
            <span>REFRESH</span>
          </button>
        </div>
      </div>

      {/* Main Pure Dumb Terminal Scrollback Buffer */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4 leading-snug"
      >
        {entries.map((entry) => {
          if (entry.kind === 'welcome' || entry.kind === 'text') {
            return (
              <div key={entry.id} className="space-y-1">
                {entry.command && (
                  <div className="text-[#FFD060] font-bold">&gt;{entry.command}</div>
                )}
                <pre className="whitespace-pre-wrap text-amber-400/95">{entry.text}</pre>
              </div>
            );
          }

          if (entry.kind === 'error') {
            return (
              <div key={entry.id} className="space-y-1">
                {entry.command && (
                  <div className="text-[#FFD060] font-bold">&gt;{entry.command}</div>
                )}
                <pre className="whitespace-pre-wrap text-red-400">{entry.text}</pre>
              </div>
            );
          }

          if (entry.kind === 'an' && entry.anData) {
            const d = entry.anData;
            const origCode = d.origin.iata || d.origin.icao;
            const destCode = d.dest.iata || d.dest.icao;
            const sameAirport = d.origin.icao === d.dest.icao;
            const pairFallback = `${origCode}-${destCode}`;

            const lockedFlights = sameAirport ? d.originFlights : d.exactMatches;
            const flightLines = lockedFlights.map((f, i) =>
              formatTerminalFlightLine(
                i + 1,
                f,
                d.dateStr,
                sameAirport ? '---' : d.estBlockDuration,
                sameAirport ? origCode : pairFallback,
                clockFmt
              )
            );

            const header = sameAirport
              ? [
                  `** AMADEUS STATION SCHEDULE - AN **  ${origCode} ${d.origin.name.toUpperCase()}  ${d.dateStr}`,
                  `STATION: ${origCode} (${d.origin.location})  ·  LOCKED DEPARTURES (${lockedFlights.length})`,
                  '',
                  'LN  FLIGHT    DATE    ROUTE    DEP    ARR/ETA   ELAP   EQP   STATUS CARRIER',
                  '--------------------------------------------------------------------------------',
                ].join('\n')
              : [
                  `** AMADEUS AVAILABILITY - AN **  ${origCode}-${destCode} (${d.dest.name.toUpperCase()})  ${d.dateStr}`,
                  `ROUTE LOCKED: ${origCode} (${d.origin.location}) -> ${destCode} (${d.dest.location})  ·  ${d.routeDistanceNm.toLocaleString()} NM (${d.estBlockDuration})`,
                  '',
                  'LN  FLIGHT    DATE    ROUTE    DEP    ARR/ETA   ELAP   EQP   STATUS CARRIER',
                  '--------------------------------------------------------------------------------',
                ].join('\n');

            return (
              <div key={entry.id} className="space-y-1">
                <div className="text-[#FFD060] font-bold">&gt;{entry.command}</div>
                <pre className="whitespace-pre overflow-x-auto text-[#FFB000]">
                  {header}
                  {'\n'}
                  {flightLines.length > 0
                    ? flightLines.join('\n')
                    : sameAirport
                      ? `  (NO LIVE ADS-B FLIGHTS ACTIVE AT ${origCode} RIGHT NOW)`
                      : `  (0 LIVE ADS-B FLIGHTS ACTIVE ON ROUTE ${origCode}-${destCode} RIGHT NOW)`}
                </pre>
              </div>
            );
          }

          if (entry.kind === 'board' && entry.boardData) {
            const b = entry.boardData;
            const stn = b.airport.iata || b.airport.icao;
            const rows = (b.flights || []).slice(0, 18);
            const lines = [
              `STATION ${b.airport.icao}/${b.airport.iata || '---'} - ${b.airport.name.toUpperCase()}`,
              'LN  FLIGHT    DATE    ROUTE    DEP    ARR/ETA   ELAP   EQP   STATUS CARRIER',
              '--------------------------------------------------------------------------------',
              ...rows.map((f, i) =>
                formatTerminalFlightLine(i + 1, f, 'TODAY', '---', stn, clockFmt)
              ),
            ];
            return (
              <div key={entry.id} className="space-y-1">
                <div className="text-[#FFD060] font-bold">&gt;{entry.command}</div>
                <pre className="whitespace-pre overflow-x-auto text-[#FFB000]">
                  {lines.join('\n')}
                </pre>
              </div>
            );
          }

          if (entry.kind === 'lookup' && entry.flights) {
            const rows = entry.flights.slice(0, 16);
            const lines = [
              `LOOKUP: ${entry.lookupTitle || 'FLIGHT'} (${rows.length} RESULT${rows.length === 1 ? '' : 'S'})`,
              'LN  FLIGHT    DATE    ROUTE    DEP    ARR/ETA   ELAP   EQP   STATUS CARRIER',
              '--------------------------------------------------------------------------------',
              ...(rows.length > 0
                ? rows.map((f, i) =>
                    formatTerminalFlightLine(i + 1, f, 'LIVE', '---', '---', clockFmt)
                  )
                : ['  NO ACTIVE FLIGHT MATCHED THAT QUERY']),
            ];
            return (
              <div key={entry.id} className="space-y-1">
                <div className="text-[#FFD060] font-bold">&gt;{entry.command}</div>
                <pre className="whitespace-pre overflow-x-auto text-[#FFB000]">
                  {lines.join('\n')}
                </pre>
              </div>
            );
          }

          return null;
        })}

        {loading && (
          <div className="text-amber-400">QUERYING SCHEDULE FEED FOR {lastCommand}...</div>
        )}
      </div>

      {/* Classic Bottom Dumb Terminal Prompt */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          executeCommand(cmdInput);
          setCmdInput('');
        }}
        className="shrink-0 flex items-center gap-2 px-4 py-2 bg-[#060400] border-t border-amber-800/80"
      >
        <span className="text-[#FFB000] font-bold select-none">&gt;</span>
        <input
          ref={inputRef}
          type="text"
          value={cmdInput}
          onChange={(e) => setCmdInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (cmdHistory.length === 0) return;
              const next = Math.min(cmdHistory.length - 1, cmdHistIdx + 1);
              setCmdHistIdx(next);
              setCmdInput(cmdHistory[next]);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (cmdHistIdx <= 0) {
                setCmdHistIdx(-1);
                setCmdInput('');
              } else {
                const next = cmdHistIdx - 1;
                setCmdHistIdx(next);
                setCmdInput(cmdHistory[next]);
              }
            }
          }}
          placeholder="AN15DECJFKLAX"
          autoFocus
          className="flex-1 bg-transparent text-[#FFB000] placeholder:text-amber-800 outline-none font-mono uppercase caret-[#FFB000]"
        />
        <button
          type="submit"
          className="px-2.5 py-0.5 border border-amber-600/80 text-amber-200 hover:bg-[#FFB000] hover:text-[#060400] text-[11px] font-bold whitespace-nowrap"
        >
          ENTER
        </button>
      </form>
    </div>
  );
};
