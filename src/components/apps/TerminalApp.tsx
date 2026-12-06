import React, { useState, useRef, useEffect } from 'react';
import { Terminal as TerminalIcon } from 'lucide-react';
import { fileSystem } from '../../services/fileSystem';
import { sound } from '../../services/sound';
import { weatherService } from '../../services/weatherService';
import {
  clearAllSudoEffects,
  collectSudoContextSnapshot,
  executeSudoPlan,
  parseSudoCommandText,
  type SudoExecutionPlan,
} from '../../services/sudoRuntime';

interface TerminalAppProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
  onSetTheme?: (t: 'dark' | 'light') => void;
  isGuest?: boolean;
}

interface CommandLog {
  command?: string;
  output: string | React.ReactNode;
  isError?: boolean;
}

export const TerminalApp: React.FC<TerminalAppProps> = ({ onNotify, onSetTheme, isGuest = false }) => {
  const [history, setHistory] = useState<CommandLog[]>([
    {
      output: (
        <div className="text-slate-400 mb-2">
          NovaOS Command Shell [Version 2.4.0]
          <br />
          Type <span className="text-emerald-400 font-bold">help</span> to list available shell commands, or <span className="text-amber-400 font-bold">$Sudo &lt;command&gt;</span> when Admin is unlocked.
        </div>
      ),
    },
  ]);
  const [inputVal, setInputVal] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [history]);

  const executeCommand = async (cmdStr: string) => {
    const raw = cmdStr.trim();
    if (!raw) return;

    sound.playClick();
    setCmdHistory((prev) => [...prev, raw]);
    setHistoryIndex(-1);

    if (/^\$sudo\b/i.test(raw)) {
      let hasAdmin = false;
      try {
        hasAdmin = localStorage.getItem('novaos_messages_admin') === 'true';
      } catch {
        hasAdmin = false;
      }

      if (isGuest || !hasAdmin) {
        setHistory((prev) => [
          ...prev,
          {
            command: raw,
            isError: true,
            output: (
              <span className="text-rose-400">
                [sudo] Permission denied: Administrator access required (unlock via Settings &gt; Admin Settings &gt; Bureaucrat Settings).
              </span>
            ),
          },
        ]);
        setInputVal('');
        return;
      }

      const parsed = parseSudoCommandText(raw);
      if (!parsed.directive) {
        setHistory((prev) => [
          ...prev,
          {
            command: raw,
            output: (
              <span className="text-amber-300">
                Usage: $Sudo &lt;instruction&gt; — e.g. $Sudo start nuke, $Sudo give 10000 Kahoot points, $Sudo reset
              </span>
            ),
          },
        ]);
        setInputVal('');
        return;
      }

      if (/^(reset|clear_all|stop fx|kill fx)$/i.test(parsed.directive)) {
        const cleared = clearAllSudoEffects();
        setHistory((prev) => [
          ...prev,
          {
            command: raw,
            output: (
              <span className="text-emerald-400">
                [root@novaos] Cleared {cleared} active $Sudo runtime effect(s).
              </span>
            ),
          },
        ]);
        setInputVal('');
        return;
      }

      setInputVal('');
      try {
        const res = await fetch('/api/admin/sudo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-novaos-admin': 'true',
          },
          body: JSON.stringify({
            command: raw,
            context: collectSudoContextSnapshot(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.plan) {
          setHistory((prev) => [
            ...prev,
            {
              command: raw,
              isError: true,
              output: (
                <span className="text-rose-400">
                  [sudo error] {data?.error || `Request failed (${res.status})`}
                </span>
              ),
            },
          ]);
          return;
        }
        const plan = data.plan as SudoExecutionPlan;
        const execOutcome = await executeSudoPlan(plan, onNotify);
        setHistory((prev) => [
          ...prev,
          {
            command: raw,
            output: (
              <div className="space-y-1">
                <div className="text-amber-300 font-semibold">[Gemini $Sudo · {data.model}] {plan.intentSummary}</div>
                {Array.isArray(plan.terminalLog) && plan.terminalLog.length > 0 && (
                  <pre className="text-emerald-300 whitespace-pre-wrap text-[11px] leading-relaxed">
                    {plan.terminalLog.join('\n')}
                  </pre>
                )}
                {execOutcome.details.length > 0 && (
                  <div className="text-slate-400 text-[11px] space-y-0.5">
                    {execOutcome.details.map((line, i) => (
                      <div key={i}>• {line}</div>
                    ))}
                  </div>
                )}
              </div>
            ),
          },
        ]);
      } catch (err: any) {
        setHistory((prev) => [
          ...prev,
          {
            command: raw,
            isError: true,
            output: (
              <span className="text-rose-400">
                [sudo error] {err?.message || 'Network failure contacting /api/admin/sudo'}
              </span>
            ),
          },
        ]);
      }
      return;
    }

    if (/^AN\d{0,2}[A-Z]{0,3}/i.test(raw) && /^AN(?:\d{1,2}[A-Z]{3}|[A-Z]{6}|\s)/i.test(raw)) {
      if (isGuest) {
        setHistory((prev) => [
          ...prev,
          {
            command: raw,
            output: (
              <span className="text-amber-400">
                Guest Mode (Local Only): Live ADS-B flight schedules are disabled.
              </span>
            ),
          },
        ]);
        setInputVal('');
        return;
      }
      setInputVal('');
      try {
        const anRes = await fetch(`/api/flights/an?cmd=${encodeURIComponent(raw.toUpperCase())}`);
        const anData = await anRes.json();
        if (!anRes.ok || !anData.ok) {
          setHistory((prev) => [
            ...prev,
            {
              command: raw,
              isError: true,
              output: <span className="text-red-400">AN query error: {anData.error || anRes.status}</span>,
            },
          ]);
        } else {
          const exactList = Array.isArray(anData.exactMatches) ? anData.exactMatches : [];
          const originList = Array.isArray(anData.originFlights) ? anData.originFlights : [];
          const sameAirport = anData.origin?.icao && anData.origin?.icao === anData.dest?.icao;
          const lockedRows = (sameAirport ? originList : exactList).slice(0, 20);
          const origCode = anData.origin?.iata || anData.origin?.icao || '---';
          const destCode = anData.dest?.iata || anData.dest?.icao || '---';
          const lines = [
            `** AMADEUS AVAILABILITY - AN **  ${anData.command}  DATE:${anData.dateStr || '---'}  ROUTE:${sameAirport ? origCode : `${origCode}-${destCode}`}  ${anData.routeDistanceNm ? `${anData.routeDistanceNm}NM (${anData.estBlockDuration || '--:--'})` : ''}`,
            'LN FLIGHT     PAIR       AIRLINE              EQP  ETA/STAT   ALT      PHASE',
            '---------------------------------------------------------------------------',
            ...(lockedRows.length > 0
              ? lockedRows.map((r: any, idx: number) =>
                  [
                    String(idx + 1).padStart(2, ' '),
                    String(r.iataFlight || r.callsign || '').padEnd(10).slice(0, 10),
                    String(r.routeLabel && r.routeLabel !== '---' ? r.routeLabel : `${origCode}->${destCode}`).padEnd(10).slice(0, 10),
                    String(r.airline || '').padEnd(20).slice(0, 20),
                    String(r.aircraftType || '---').padEnd(4).slice(0, 4),
                    String(r.etaLabel || '---').padEnd(10).slice(0, 10),
                    String(r.altBaro === 'ground' ? 'GND' : r.altBaro ?? '---').padEnd(8).slice(0, 8),
                    String(r.phase || ''),
                  ].join(' ')
                )
              : [`  (0 LIVE ADS-B FLIGHTS ACTIVE ON ROUTE ${origCode}-${destCode} RIGHT NOW)`]),
          ];
          setHistory((prev) => [
            ...prev,
            {
              command: raw,
              output: (
                <pre className="bg-[#060400] border border-amber-800/70 p-2 text-[#FFB000] font-mono text-[11px] overflow-x-auto leading-snug">
                  {lines.join('\n')}
                </pre>
              ),
            },
          ]);
        }
      } catch {
        setHistory((prev) => [
          ...prev,
          {
            command: raw,
            isError: true,
            output: <span className="text-red-400">Unable to reach ADS-B flight schedule feed.</span>,
          },
        ]);
      }
      return;
    }

    const parts = raw.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);

    let output: React.ReactNode = '';

    switch (cmd) {
      case 'help':
        output = (
          <div className="space-y-1 text-slate-300">
            <div>Available Commands:</div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 pl-2 text-slate-400">
              <div><strong className="text-emerald-400">help</strong> - List commands</div>
              <div><strong className="text-emerald-400">ls</strong> - List files in OS filesystem</div>
              <div><strong className="text-emerald-400">cat &lt;file&gt;</strong> - Print file contents</div>
              <div><strong className="text-emerald-400">neofetch</strong> - System hardware specs & logo</div>
              <div><strong className="text-emerald-400">date</strong> - Print current date and time</div>
              <div><strong className="text-emerald-400">calc &lt;expr&gt;</strong> - Calculate math formula</div>
              <div><strong className="text-emerald-400">clear</strong> - Clear console screen</div>
              <div><strong className="text-emerald-400">echo &lt;text&gt;</strong> - Echo text to terminal</div>
              <div><strong className="text-emerald-400">whoami</strong> - Current user account</div>
              <div><strong className="text-emerald-400">uname -a</strong> - Kernel and build release</div>
              <div><strong className="text-emerald-400">weather</strong> - Quick weather snapshot</div>
              <div><strong className="text-emerald-400">flights [AN15DECJFKLAX|code]</strong> - Amber flight schedule board</div>
              <div><strong className="text-emerald-400">theme &lt;dark|light&gt;</strong> - Toggle UI theme</div>
            </div>
          </div>
        );
        break;

      case 'ls':
      case 'dir':
        const files = fileSystem.getFiles();
        output = (
          <div className="space-y-1">
            <div className="text-slate-500 font-mono text-[11px]">Directory: /home/user/NovaOS</div>
            <div className="grid grid-cols-3 gap-2 text-slate-300">
              {files.map((f) => (
                <div key={f.id} className="truncate">
                  <span className="text-blue-400 font-semibold">{f.name}</span>{' '}
                  <span className="text-slate-600 font-mono text-[10px]">({f.size})</span>
                </div>
              ))}
            </div>
          </div>
        );
        break;

      case 'cat':
        if (!args[0]) {
          output = <span className="text-red-400">Usage: cat &lt;filename&gt;</span>;
        } else {
          const match = fileSystem.getFiles().find((f) => f.name.toLowerCase() === args[0].toLowerCase());
          if (match) {
            output = (
              <pre className="text-slate-300 font-mono text-xs whitespace-pre-wrap">
                {typeof match.content === 'string'
                  ? match.content
                  : JSON.stringify(match.content, null, 2)}
              </pre>
            );
          } else {
            output = <span className="text-red-400">cat: {args[0]}: No such file</span>;
          }
        }
        break;

      case 'neofetch':
        output = (
          <div className="flex gap-4 font-mono text-xs my-2">
            <pre className="text-blue-400 select-none">
{`    /\\_/\\  
   ( o.o ) 
    > ^ <  
  NovaOS 2.4`}
            </pre>
            <div className="space-y-0.5 text-slate-300">
              <div><strong className="text-blue-400">user</strong>@<strong className="text-emerald-400">novaos-workstation</strong></div>
              <div className="text-slate-600">------------------------------</div>
              <div><strong>OS:</strong> NovaOS x86_64 Web Edition</div>
              <div><strong>Kernel:</strong> 6.12.4-novaos-wasm</div>
              <div><strong>Uptime:</strong> 4 hours, 28 mins</div>
              <div><strong>Shell:</strong> nova-sh 2.4</div>
              <div><strong>Resolution:</strong> {window.innerWidth}x{window.innerHeight}</div>
              <div><strong>WM:</strong> Nova Window Compositor (Composite 60fps)</div>
              <div><strong>Terminal:</strong> NovaTerm WebGL</div>
              <div><strong>CPU:</strong> Virtual Quad-Core HyperThreaded @ 3.4GHz</div>
              <div><strong>Memory:</strong> 1840MiB / 8192MiB</div>
            </div>
          </div>
        );
        break;

      case 'date':
        output = new Date().toString();
        break;

      case 'whoami':
        output = isGuest ? 'guest@novaos-local (Local Mode Only)' : 'root / nova_engineer';
        break;

      case 'uname':
        output = 'Linux novaos 6.12.4-novaos-wasm #1 SMP PREEMPT 2026 x86_64 GNU/Linux';
        break;

      case 'echo':
        output = args.join(' ');
        break;

      case 'calc':
        try {
          const expr = args.join(' ');
          if (/^[0-9+\-*/().\s]+$/.test(expr)) {
            // eslint-disable-next-line no-eval
            const result = Function(`'use strict'; return (${expr})`)();
            output = `= ${result}`;
          } else {
            output = <span className="text-red-400">Invalid mathematical expression</span>;
          }
        } catch {
          output = <span className="text-red-400">Calculation error</span>;
        }
        break;

      case 'weather':
        if (isGuest) {
          output = (
            <span className="text-amber-400">
              Guest Mode (Local Only): Online weather lookup is disabled.
            </span>
          );
          break;
        }
        try {
          const w = await weatherService.getWeather();
          output = (
            <div className="font-mono text-xs text-slate-200">
              <span className="text-cyan-400 font-bold">{w.city}{w.region ? `, ${w.region}` : ''} ({w.country})</span>: {w.tempF}°F ({w.tempC}°C) - {w.condition}. Humidity: {w.humidity}%, Wind: {w.windMph} mph.
            </div>
          );
        } catch {
          output = 'Unable to detect location weather. Try checking network connection.';
        }
        break;

      case 'flights':
      case 'fids':
        if (isGuest) {
          output = (
            <span className="text-amber-400">
              Guest Mode (Local Only): Live ADS-B flight schedules are disabled.
            </span>
          );
          break;
        }
        try {
          const joinedArg = args.join(' ').trim().toUpperCase();
          if (joinedArg.startsWith('AN')) {
            const anRes = await fetch(`/api/flights/an?cmd=${encodeURIComponent(joinedArg)}`);
            const anData = await anRes.json();
            if (!anRes.ok || !anData.ok) {
              output = <span className="text-red-400">AN query error: {anData.error || anRes.status}</span>;
            } else {
              const exactList = Array.isArray(anData.exactMatches) ? anData.exactMatches : [];
              const originList = Array.isArray(anData.originFlights) ? anData.originFlights : [];
              const sameAirport = anData.origin?.icao && anData.origin?.icao === anData.dest?.icao;
              const lockedRows = (sameAirport ? originList : exactList).slice(0, 20);
              const origCode = anData.origin?.iata || anData.origin?.icao || '---';
              const destCode = anData.dest?.iata || anData.dest?.icao || '---';
              const lines = [
                `** ${anData.command} **  DATE:${anData.dateStr || '---'}  ROUTE:${sameAirport ? origCode : `${origCode}-${destCode}`}  ${anData.routeDistanceNm ? `${anData.routeDistanceNm}NM (${anData.estBlockDuration || '--:--'})` : ''}`,
                'LN FLIGHT     PAIR       AIRLINE              EQP  ETA/STAT   ALT      PHASE',
                '---------------------------------------------------------------------------',
                ...(lockedRows.length > 0
                  ? lockedRows.map((r: any, idx: number) =>
                      [
                        String(idx + 1).padStart(2, ' '),
                        String(r.iataFlight || r.callsign || '').padEnd(10).slice(0, 10),
                        String(r.routeLabel && r.routeLabel !== '---' ? r.routeLabel : `${origCode}->${destCode}`).padEnd(10).slice(0, 10),
                        String(r.airline || '').padEnd(20).slice(0, 20),
                        String(r.aircraftType || '---').padEnd(4).slice(0, 4),
                        String(r.etaLabel || '---').padEnd(10).slice(0, 10),
                        String(r.altBaro === 'ground' ? 'GND' : r.altBaro ?? '---').padEnd(8).slice(0, 8),
                        String(r.phase || ''),
                      ].join(' ')
                    )
                  : [`  (0 LIVE ADS-B FLIGHTS ACTIVE ON ROUTE ${origCode}-${destCode} RIGHT NOW)`]),
              ];
              output = (
                <pre className="bg-[#060400] border border-amber-800/70 p-2 text-[#FFB000] font-mono text-[11px] overflow-x-auto leading-snug">
                  {lines.join('\n')}
                </pre>
              );
            }
          } else {
            const station = (args[0] || 'PHNL').toUpperCase();
            const fRes = await fetch(`/api/flights/board?airport=${encodeURIComponent(station)}&radius=80&mode=all`);
            const fData = await fRes.json();
            if (!fRes.ok || !fData.ok) {
              output = <span className="text-red-400">Flight feed error: {fData.error || fRes.status}</span>;
            } else {
              const rows = (fData.flights || []).slice(0, 14);
              const lines = [
                `STATION ${fData.airport.icao}/${fData.airport.iata || '---'} - ${fData.airport.name.toUpperCase()} (${fData.counts.total} TRACKS)`,
                'FLIGHT     AIRLINE             TYPE  PHASE  ALT      SPD    DIST    ETA/STAT',
                '---------------------------------------------------------------------------',
                ...rows.map((r: any) =>
                  [
                    String(r.callsign || '').padEnd(10).slice(0, 10),
                    String(r.airline || '').padEnd(19).slice(0, 19),
                    String(r.aircraftType || '').padEnd(5).slice(0, 5),
                    String(r.phase || '').padEnd(6).slice(0, 6),
                    String(r.altBaro === 'ground' ? 'GND' : r.altBaro ?? '---').padEnd(8).slice(0, 8),
                    String(r.groundSpeedKts !== null ? `${r.groundSpeedKts}KT` : '---').padEnd(6).slice(0, 6),
                    String(r.distanceNm !== null ? `${r.distanceNm.toFixed(1)}NM` : '---').padEnd(7).slice(0, 7),
                    String(r.etaLabel || ''),
                  ].join(' ')
                ),
              ];
              output = (
                <pre className="bg-[#060400] border border-amber-800/70 p-2 text-[#FFB000] font-mono text-[11px] overflow-x-auto leading-snug">
                  {lines.join('\n')}
                </pre>
              );
            }
          }
        } catch {
          output = <span className="text-red-400">Unable to reach ADS-B flight schedule feed.</span>;
        }
        break;

      case 'theme':
        if (args[0] === 'light' || args[0] === 'dark') {
          onSetTheme?.(args[0]);
          output = `Switched desktop theme to ${args[0]}`;
        } else {
          output = 'Usage: theme <dark|light>';
        }
        break;

      case 'clear':
        setHistory([]);
        setInputVal('');
        return;

      default:
        output = <span className="text-red-400">Command not found: "{cmd}". Type 'help' for commands.</span>;
    }

    setHistory((prev) => [...prev, { command: raw, output }]);
    setInputVal('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      executeCommand(inputVal);
    } else if (e.key === 'ArrowUp') {
      if (cmdHistory.length > 0) {
        const nextIdx = historyIndex === -1 ? cmdHistory.length - 1 : Math.max(0, historyIndex - 1);
        setHistoryIndex(nextIdx);
        setInputVal(cmdHistory[nextIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      if (historyIndex >= 0) {
        const nextIdx = historyIndex + 1;
        if (nextIdx < cmdHistory.length) {
          setHistoryIndex(nextIdx);
          setInputVal(cmdHistory[nextIdx]);
        } else {
          setHistoryIndex(-1);
          setInputVal('');
        }
      }
    }
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-200 font-mono text-xs overflow-hidden select-text p-3">
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto space-y-2">
        {history.map((h, idx) => (
          <div key={idx} className="space-y-1">
            {h.command && (
              <div className="flex items-center gap-2 text-slate-400">
                <span className="text-emerald-400 font-bold">user@novaos:~$</span>
                <span className="text-white">{h.command}</span>
              </div>
            )}
            <div className="leading-relaxed">{h.output}</div>
          </div>
        ))}
      </div>

      {/* Input Prompt */}
      <div className="flex items-center gap-2 pt-2 border-t border-slate-900 mt-2 shrink-0">
        <span className="text-emerald-400 font-bold shrink-0">user@novaos:~$</span>
        <input
          type="text"
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          onKeyDown={handleKeyDown}
          className="flex-1 bg-transparent text-white outline-none font-mono text-xs"
          placeholder="Type command..."
        />
      </div>
    </div>
  );
};
