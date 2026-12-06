import React, { useEffect, useRef, useState } from 'react';
import { RotateCw, ShieldAlert, ShieldCheck, Camera, Lock } from 'lucide-react';
import type { BlockedRequestRecord, ContentBlockerConfig } from '../../shared/contentBlocker';
import { cookieService } from '../../services/cookieService';

export interface ChromiumConsoleEntry {
  id: string;
  time: string;
  level: string;
  text: string;
}

export interface ChromiumNetworkEntry {
  id: string;
  time: string;
  method: string;
  url: string;
  status: number;
  resourceType: string;
  blocked: boolean;
  category?: string;
  rule?: string;
}

export interface ChromiumCommand {
  seq: number;
  action: 'navigate' | 'back' | 'forward' | 'reload' | 'screenshot' | 'purge';
  url?: string;
}

interface ChromiumViewportProps {
  tabId: string;
  active: boolean;
  url: string;
  mobileMode: boolean;
  strictHttps: boolean;
  stripTrackers: boolean;
  blockerConfig?: ContentBlockerConfig;
  command?: ChromiumCommand | null;
  onMeta?: (tabId: string, url?: string, title?: string) => void;
  onLoading?: (tabId: string, loading: boolean) => void;
  onBlockedTracker?: (tabId: string, count: number, item?: BlockedRequestRecord) => void;
  onConsole?: (entry: ChromiumConsoleEntry) => void;
  onNetwork?: (entry: ChromiumNetworkEntry) => void;
  onScreenshot?: (base64Png: string, title: string, url: string) => void;
  onSwitchToE2ee?: (tabId: string) => void;
}

function getKeyModifiers(e: React.KeyboardEvent): number {
  let m = 0;
  if (e.altKey) m |= 1;
  if (e.ctrlKey) m |= 2;
  if (e.metaKey) m |= 4;
  if (e.shiftKey) m |= 8;
  return m;
}

export const ChromiumViewport: React.FC<ChromiumViewportProps> = ({
  tabId,
  active,
  url,
  mobileMode,
  strictHttps,
  stripTrackers,
  blockerConfig,
  command,
  onMeta,
  onLoading,
  onBlockedTracker,
  onConsole,
  onNetwork,
  onScreenshot,
  onSwitchToE2ee,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const lastMoveSentRef = useRef<number>(0);
  const viewportSizeRef = useRef<{ width: number; height: number }>({
    width: mobileMode ? 430 : 1280,
    height: 800,
  });

  const [frameDataUrl, setFrameDataUrl] = useState<string>('');
  const [engineVersion, setEngineVersion] = useState<string>('Chromium 155 Incognito');
  const [connecting, setConnecting] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [focused, setFocused] = useState<boolean>(false);

  const callbacksRef = useRef({
    onMeta,
    onLoading,
    onBlockedTracker,
    onConsole,
    onNetwork,
    onScreenshot,
  });
  callbacksRef.current = {
    onMeta,
    onLoading,
    onBlockedTracker,
    onConsole,
    onNetwork,
    onScreenshot,
  };

  // Connect & maintain ephemeral Incognito Chromium CDP session
  useEffect(() => {
    let cancelled = false;
    let ws: WebSocket | null = null;

    const connect = async () => {
      setConnecting(true);
      setErrorMsg(null);
      try {
        const cid = cookieService.getClientId() || 'anonymous';
        const uname = cookieService.getChosenUsername() || 'Guest';
        const res = await fetch('/api/chromium/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'NovaOS-Chromium',
            'x-novaos-client-id': cid,
            'x-novaos-username': uname,
          },
          body: JSON.stringify({}),
        });
        if (!res.ok) {
          throw new Error('Unable to allocate Incognito Chromium session.');
        }
        const data = await res.json();
        if (cancelled) return;
        if (!data?.status?.available) {
          throw new Error('Chromium binary is unavailable on this server.');
        }

        const rect = stageRef.current?.getBoundingClientRect();
        const initW = mobileMode
          ? 430
          : Math.max(480, Math.min(1600, Math.round(rect?.width || 1280)));
        const initH = Math.max(360, Math.min(1100, Math.round(rect?.height || 800)));
        viewportSizeRef.current = { width: initW, height: initH };

        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const params = new URLSearchParams({
          token: String(data.token),
          tabId,
          url: url && !url.startsWith('nova://') ? url : 'about:blank',
          width: String(initW),
          height: String(initH),
          mobile: mobileMode ? '1' : '0',
          strictHttps: strictHttps ? '1' : '0',
          stripTrackers: stripTrackers ? '1' : '0',
          clientId: cid,
          username: uname,
        });
        if (blockerConfig) {
          params.set('blocker', JSON.stringify(blockerConfig));
        }

        ws = new WebSocket(`${wsProto}//${window.location.host}/api/ws/chromium?${params.toString()}`);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          let msg: any;
          try {
            msg = JSON.parse(event.data);
          } catch {
            return;
          }
          if (msg.type === 'ready') {
            setConnecting(false);
            setErrorMsg(null);
            if (msg.version) setEngineVersion(String(msg.version));
          } else if (msg.type === 'frame' && msg.data) {
            setConnecting(false);
            setFrameDataUrl(`data:image/jpeg;base64,${msg.data}`);
          } else if (msg.type === 'meta') {
            callbacksRef.current.onMeta?.(tabId, msg.url, msg.title);
          } else if (msg.type === 'loading') {
            callbacksRef.current.onLoading?.(tabId, Boolean(msg.loading));
          } else if (msg.type === 'tracker_blocked') {
            callbacksRef.current.onBlockedTracker?.(
              tabId,
              Number(msg.count || 0),
              msg.item as BlockedRequestRecord | undefined
            );
          } else if (msg.type === 'console') {
            callbacksRef.current.onConsole?.({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              time: new Date().toLocaleTimeString(),
              level: String(msg.level || 'log'),
              text: String(msg.text || ''),
            });
          } else if (msg.type === 'network') {
            callbacksRef.current.onNetwork?.({
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              time: new Date().toLocaleTimeString(),
              method: String(msg.method || 'GET'),
              url: String(msg.url || ''),
              status: Number(msg.status || 0),
              resourceType: String(msg.resourceType || ''),
              blocked: Boolean(msg.blocked),
              category: msg.category ? String(msg.category) : undefined,
              rule: msg.rule ? String(msg.rule) : undefined,
            });
          } else if (msg.type === 'screenshot' && msg.data) {
            callbacksRef.current.onScreenshot?.(
              String(msg.data),
              String(msg.title || 'Chromium Capture'),
              String(msg.url || url)
            );
          } else if (msg.type === 'error') {
            setConnecting(false);
            setErrorMsg(String(msg.message || 'Chromium navigation error'));
          }
        };

        ws.onerror = () => {
          if (!cancelled) {
            setConnecting(false);
            setErrorMsg('Chromium live stream connection lost.');
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
        };
      } catch (err: any) {
        if (!cancelled) {
          setConnecting(false);
          setErrorMsg(err?.message || 'Failed to launch Chromium Incognito');
        }
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (ws) {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'purge' }));
          }
          ws.close();
        } catch {
          // ignore
        }
      }
      wsRef.current = null;
    };
  }, [tabId]);

  // Forward live privacy setting updates
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'settings', strictHttps, stripTrackers, blockerConfig }));
    }
  }, [strictHttps, stripTrackers, blockerConfig]);

  // Responsive viewport resizing
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 120 || rect.height < 120) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const w = mobileMode
          ? 430
          : Math.max(480, Math.min(1600, Math.round(rect.width)));
        const h = Math.max(360, Math.min(1100, Math.round(rect.height)));
        viewportSizeRef.current = { width: w, height: h };
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'resize', width: w, height: h, mobile: mobileMode }));
        }
      }, 220);
    });
    observer.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [mobileMode]);

  // Dispatch navigation/history/screenshot/purge commands from parent toolbar
  useEffect(() => {
    if (!command) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    if (command.action === 'navigate' && command.url) {
      setErrorMsg(null);
      ws.send(JSON.stringify({ type: 'navigate', url: command.url }));
    } else if (command.action === 'back') {
      ws.send(JSON.stringify({ type: 'back' }));
    } else if (command.action === 'forward') {
      ws.send(JSON.stringify({ type: 'forward' }));
    } else if (command.action === 'reload') {
      setErrorMsg(null);
      ws.send(JSON.stringify({ type: 'reload' }));
    } else if (command.action === 'screenshot') {
      ws.send(JSON.stringify({ type: 'screenshot' }));
    } else if (command.action === 'purge') {
      ws.send(JSON.stringify({ type: 'purge' }));
      setFrameDataUrl('');
    }
  }, [command]);

  const toViewportCoords = (e: React.MouseEvent<HTMLElement>) => {
    const imgEl = e.currentTarget;
    const rect = imgEl.getBoundingClientRect();
    const vw = viewportSizeRef.current.width;
    const vh = viewportSizeRef.current.height;
    const x = rect.width > 0 ? Math.round(((e.clientX - rect.left) / rect.width) * vw) : 0;
    const y = rect.height > 0 ? Math.round(((e.clientY - rect.top) / rect.height) * vh) : 0;
    return {
      x: Math.max(0, Math.min(vw, x)),
      y: Math.max(0, Math.min(vh, y)),
    };
  };

  const sendWs = (payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const isYouTube = /(?:youtube\.com|youtu\.be)/i.test(url);

  return (
    <div
      className={
        active
          ? 'flex-1 flex flex-col bg-[#16171B] relative min-h-0'
          : 'hidden'
      }
    >
      {/* Subtle Chromium Private Banner Strip */}
      <div className="px-3 py-1 bg-[#202126] border-b border-[#32353D] text-[11px] text-slate-300 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="font-medium text-slate-100 whitespace-nowrap">{engineVersion}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="text-slate-400 truncate">
            Ephemeral Incognito RAM Context (WebRTC blocked, DNT/GPC active)
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => sendWs({ type: 'screenshot' })}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#2D3038] hover:bg-[#383C46] text-slate-200 whitespace-nowrap transition-colors"
            title="Capture lossless PNG screenshot to NovaOS Files"
          >
            <Camera className="w-3 h-3 text-cyan-400" />
            <span>Screenshot</span>
          </button>
          {onSwitchToE2ee && (
            <button
              type="button"
              onClick={() => onSwitchToE2ee(tabId)}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-800/60 hover:bg-emerald-900/60 text-emerald-300 whitespace-nowrap transition-colors"
              title="Switch tab back to 512-Bit E2EE Tunnel (recommended for YouTube audio)"
            >
              <Lock className="w-3 h-3" />
              <span>{isYouTube ? 'Enable Audio (512-Bit E2EE)' : 'Use 512-Bit E2EE'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Interactive Chromium Canvas Stage */}
      <div
        ref={stageRef}
        className={`flex-1 relative min-h-0 overflow-hidden bg-[#121316] flex items-center justify-center ${
          focused ? 'ring-1 ring-inset ring-emerald-500/30' : ''
        }`}
      >
        {frameDataUrl ? (
          <img
            src={frameDataUrl}
            alt="Chromium Incognito Live Viewport"
            tabIndex={0}
            draggable={false}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onMouseMove={(e) => {
              const now = performance.now();
              if (now - lastMoveSentRef.current < 32) return;
              lastMoveSentRef.current = now;
              const pt = toViewportCoords(e);
              sendWs({ type: 'mouse', action: 'move', ...pt });
            }}
            onMouseDown={(e) => {
              e.currentTarget.focus();
              const pt = toViewportCoords(e);
              const btn = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left';
              sendWs({ type: 'mouse', action: 'down', button: btn, clickCount: 1, ...pt });
            }}
            onMouseUp={(e) => {
              const pt = toViewportCoords(e);
              const btn = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left';
              sendWs({ type: 'mouse', action: 'up', button: btn, clickCount: 1, ...pt });
            }}
            onWheel={(e) => {
              const pt = toViewportCoords(e);
              sendWs({
                type: 'mouse',
                action: 'wheel',
                deltaX: Math.round(e.deltaX),
                deltaY: Math.round(e.deltaY),
                ...pt,
              });
            }}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
                return;
              }
              e.preventDefault();
              const modifiers = getKeyModifiers(e);
              const isPrintable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
              sendWs({
                type: 'key',
                action: 'down',
                key: e.key,
                code: e.code,
                keyCode: e.keyCode || e.which,
                text: isPrintable ? e.key : undefined,
                modifiers,
              });
              if (e.key === 'Enter') {
                sendWs({
                  type: 'key',
                  action: 'char',
                  key: 'Enter',
                  code: 'Enter',
                  keyCode: 13,
                  text: '\r',
                  modifiers,
                });
              }
            }}
            onKeyUp={(e) => {
              e.preventDefault();
              sendWs({
                type: 'key',
                action: 'up',
                key: e.key,
                code: e.code,
                keyCode: e.keyCode || e.which,
                modifiers: getKeyModifiers(e),
              });
            }}
            onPaste={(e) => {
              const txt = e.clipboardData?.getData('text');
              if (txt) {
                e.preventDefault();
                sendWs({ type: 'paste', text: txt });
              }
            }}
            className={
              mobileMode
                ? 'w-full max-w-[430px] h-full object-contain bg-white shadow-2xl cursor-default outline-none select-none'
                : 'w-full h-full object-contain bg-white cursor-default outline-none select-none'
            }
          />
        ) : null}

        {connecting && !errorMsg && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#18191D]/95 text-slate-300 gap-2.5 p-6">
            <RotateCw className="w-6 h-6 text-emerald-400 animate-spin" />
            <div className="text-xs font-medium text-white">Starting Ephemeral Chromium 155 Incognito Context…</div>
            <div className="text-[11px] font-mono text-slate-500 truncate max-w-md">{url}</div>
          </div>
        )}

        {errorMsg && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#18191D]/95 text-center p-8">
            <div className="w-11 h-11 rounded-full bg-[#292B30] border border-[#3B3E47] flex items-center justify-center text-amber-400 mb-3">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-white mb-1">Chromium Private Tab Notice</h3>
            <p className="text-xs text-slate-400 max-w-md mb-4 leading-relaxed">{errorMsg}</p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  sendWs({ type: 'navigate', url });
                }}
                className="px-4 py-1.5 rounded-full bg-[#3A3D45] hover:bg-[#494D57] text-white text-xs font-medium transition-colors"
              >
                Retry in Chromium
              </button>
              {onSwitchToE2ee && (
                <button
                  type="button"
                  onClick={() => onSwitchToE2ee(tabId)}
                  className="px-4 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors"
                >
                  Open in 512-Bit E2EE Tunnel
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
