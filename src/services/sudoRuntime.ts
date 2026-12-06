import { fileSystem } from './fileSystem';
import { sound } from './sound';
import { AppId } from '../types/os';
import { broadcastShopUpdate, type ShopState } from './shopClient';

export type SudoDesktopFxKind =
  | 'matrix_rain'
  | 'confetti'
  | 'earthquake'
  | 'glitch'
  | 'rainbow_rgb'
  | 'gravity_chaos'
  | 'bsod'
  | 'neon_overdrive'
  | 'clear_all';

export interface SudoNukeAction {
  type: 'nuke';
  targetLabel?: string;
  countdownSeconds?: number;
  intensity?: 'standard' | 'mega';
}

export interface SudoDesktopFxAction {
  type: 'desktop_fx';
  fx: SudoDesktopFxKind;
  durationMs?: number;
  label?: string;
  accentText?: string;
}

export interface SudoBrowserInjectAction {
  type: 'browser_inject';
  targetHint?: string;
  pointsDelta?: number;
  pointsSet?: number;
  label?: string;
  bannerText?: string;
  openUrlIfNone?: string;
  injectScript?: string;
}

export interface SudoAppControlAction {
  type: 'app_control';
  operation:
    | 'open_app'
    | 'close_all_windows'
    | 'set_theme'
    | 'open_url'
    | 'create_note'
    | 'game_boost';
  appId?: AppId;
  theme?: 'dark' | 'light';
  url?: string;
  noteTitle?: string;
  noteBody?: string;
  boostTarget?: string;
  boostAmount?: number;
}

export interface SudoCustomScriptAction {
  type: 'custom_script';
  label: string;
  code: string;
  durationMs?: number;
}

export interface SudoServerAction {
  type: 'server_action';
  operation: 'none' | 'clear_ai_changes' | 'purge_expired_files';
}

export interface SudoShopControlAction {
  type: 'shop_control';
  operation:
    | 'open_shop'
    | 'restock_all';
  delta?: number;
}

export type SudoAction =
  | SudoNukeAction
  | SudoDesktopFxAction
  | SudoBrowserInjectAction
  | SudoAppControlAction
  | SudoCustomScriptAction
  | SudoServerAction
  | SudoShopControlAction;

export interface SudoExecutionPlan {
  command: string;
  intentSummary: string;
  terminalLog: string[];
  actions: SudoAction[];
}

export interface SudoContextSnapshot {
  isAdmin: boolean;
  isGuest: boolean;
  openWindowsCount: number;
  openBrowserUrls: Array<{ title: string; url: string }>;
}

export interface SudoExecutionReport {
  executedCount: number;
  details: string[];
  activeFxCount: number;
}

const STAGE_ID = 'novaos-sudo-stage';
const STYLE_ATTR = 'data-novaos-sudo-style';

const activeCleanupCallbacks = new Set<() => void>();
let escListenerBound = false;

export function parseSudoCommandText(rawInput: string): {
  isSudo: boolean;
  normalizedCommand: string;
  directive: string;
} {
  const trimmed = String(rawInput || '').trim();
  const match = trimmed.match(/^(?:\$?sudo)\b[\s:,-]*(.*)$/i);
  if (match) {
    const directive = (match[1] || '').trim();
    return {
      isSudo: true,
      normalizedCommand: directive ? `$Sudo ${directive}` : '$Sudo',
      directive,
    };
  }
  return {
    isSudo: false,
    normalizedCommand: trimmed ? `$Sudo ${trimmed}` : '',
    directive: trimmed,
  };
}

function ensureStage(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  let stage = document.getElementById(STAGE_ID);
  if (!stage) {
    stage = document.createElement('div');
    stage.id = STAGE_ID;
    stage.style.position = 'fixed';
    stage.style.inset = '0';
    stage.style.zIndex = '9995';
    stage.style.pointerEvents = 'none';
    stage.style.overflow = 'hidden';
    document.body.appendChild(stage);
  }
  if (!escListenerBound && typeof window !== 'undefined') {
    escListenerBound = true;
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && activeCleanupCallbacks.size > 0) {
        clearAllSudoEffects();
      }
    });
  }
  return stage;
}

function registerCleanup(fn: () => void) {
  activeCleanupCallbacks.add(fn);
}

function addManagedStyle(cssText: string): HTMLStyleElement | null {
  if (typeof document === 'undefined') return null;
  const style = document.createElement('style');
  style.setAttribute(STYLE_ATTR, '1');
  style.textContent = cssText;
  document.head.appendChild(style);
  registerCleanup(() => {
    style.remove();
  });
  return style;
}

export function getActiveSudoFxCount(): number {
  return activeCleanupCallbacks.size;
}

export function clearAllSudoEffects(): number {
  const count = activeCleanupCallbacks.size;
  for (const fn of Array.from(activeCleanupCallbacks)) {
    try {
      fn();
    } catch {
      // ignore cleanup error
    }
  }
  activeCleanupCallbacks.clear();

  if (typeof document !== 'undefined') {
    const stage = document.getElementById(STAGE_ID);
    if (stage) {
      stage.remove();
    }
    document.querySelectorAll(`style[${STYLE_ATTR}]`).forEach((el) => el.remove());
    document.documentElement.style.filter = '';
    document.body.style.transform = '';
    document.body.style.filter = '';
    document.querySelectorAll<HTMLElement>('[data-window-id]').forEach((winEl) => {
      winEl.style.transform = '';
      winEl.style.transition = '';
    });
  }
  return count;
}

function playNukeSirenAndBlastAudio(countdownSec: number) {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    let stopped = false;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.28, ctx.currentTime);
    master.connect(ctx.destination);

    // Rising klaxon pulses during countdown
    const now = ctx.currentTime;
    const totalPulses = Math.max(1, Math.min(6, Math.ceil(countdownSec)));
    for (let i = 0; i < totalPulses; i++) {
      const start = now + i * 0.9;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, start);
      osc.frequency.exponentialRampToValueAtTime(880, start + 0.42);
      osc.frequency.exponentialRampToValueAtTime(380, start + 0.8);
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.22, start + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.82);
      osc.connect(g);
      g.connect(master);
      osc.start(start);
      osc.stop(start + 0.84);
    }

    // Deep detonation rumble after countdown
    const blastTime = now + countdownSec;
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, blastTime);
    sub.frequency.exponentialRampToValueAtTime(24, blastTime + 2.8);
    subGain.gain.setValueAtTime(0.001, blastTime);
    subGain.gain.linearRampToValueAtTime(0.85, blastTime + 0.05);
    subGain.gain.exponentialRampToValueAtTime(0.001, blastTime + 3.4);
    sub.connect(subGain);
    subGain.connect(master);
    sub.start(blastTime);
    sub.stop(blastTime + 3.5);

    // Filtered noise roar
    const bufferLen = Math.floor(ctx.sampleRate * 3.5);
    const noiseBuf = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufferLen; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, blastTime);
    lp.frequency.exponentialRampToValueAtTime(140, blastTime + 3.2);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, blastTime);
    nGain.gain.linearRampToValueAtTime(0.65, blastTime + 0.06);
    nGain.gain.exponentialRampToValueAtTime(0.001, blastTime + 3.4);
    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(master);
    noise.start(blastTime);
    noise.stop(blastTime + 3.45);

    registerCleanup(() => {
      if (!stopped) {
        stopped = true;
        ctx.close().catch(() => {});
      }
    });
  } catch {
    // ignore WebAudio restrictions
  }
}

function launchNukeSequence(action: SudoNukeAction): string {
  const stage = ensureStage();
  if (!stage) return 'No DOM stage available.';

  const countdownSec = Math.max(1, Math.min(8, Math.round(action.countdownSeconds ?? 3)));
  const targetLabel = (action.targetLabel || 'NOVAOS CORE // SECTOR-01').slice(0, 60);

  playNukeSirenAndBlastAudio(countdownSec);

  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.inset = '0';
  wrapper.style.pointerEvents = 'auto';
  wrapper.style.zIndex = '9998';
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.alignItems = 'center';
  wrapper.style.justifyContent = 'center';
  wrapper.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  stage.appendChild(wrapper);

  const canvas = document.createElement('canvas');
  canvas.style.position = 'fixed';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.pointerEvents = 'none';
  wrapper.appendChild(canvas);

  const hud = document.createElement('div');
  hud.style.position = 'relative';
  hud.style.zIndex = '2';
  hud.style.padding = '22px 28px';
  hud.style.borderRadius = '16px';
  hud.style.background = 'rgba(10, 8, 12, 0.88)';
  hud.style.border = '1px solid rgba(239, 68, 68, 0.7)';
  hud.style.boxShadow = '0 0 60px rgba(239, 68, 68, 0.35)';
  hud.style.color = '#fef2f2';
  hud.style.textAlign = 'center';
  hud.style.maxWidth = '420px';
  wrapper.appendChild(hud);

  const titleEl = document.createElement('div');
  titleEl.style.fontSize = '11px';
  titleEl.style.fontWeight = '800';
  titleEl.style.letterSpacing = '0.2em';
  titleEl.style.color = '#f87171';
  titleEl.textContent = '⚠ $SUDO THERMONUCLEAR STRIKE ARMED';
  hud.appendChild(titleEl);

  const targetEl = document.createElement('div');
  targetEl.style.fontSize = '12px';
  targetEl.style.color = '#cbd5e1';
  targetEl.style.marginTop = '6px';
  targetEl.textContent = `TARGET: ${targetLabel}`;
  hud.appendChild(targetEl);

  const countEl = document.createElement('div');
  countEl.style.fontSize = '54px';
  countEl.style.fontWeight = '900';
  countEl.style.lineHeight = '1.1';
  countEl.style.margin = '12px 0';
  countEl.style.color = '#ffffff';
  countEl.textContent = `T-${countdownSec}`;
  hud.appendChild(countEl);

  const abortBtn = document.createElement('button');
  abortBtn.type = 'button';
  abortBtn.textContent = 'ABORT / CLEAR FX (ESC)';
  abortBtn.style.padding = '8px 14px';
  abortBtn.style.borderRadius = '8px';
  abortBtn.style.background = 'rgba(239, 68, 68, 0.2)';
  abortBtn.style.border = '1px solid rgba(248, 113, 113, 0.6)';
  abortBtn.style.color = '#fecaca';
  abortBtn.style.fontSize = '11px';
  abortBtn.style.fontWeight = '700';
  abortBtn.style.cursor = 'pointer';
  abortBtn.onclick = () => clearAllSudoEffects();
  hud.appendChild(abortBtn);

  let rafId = 0;
  let cleaned = false;
  let remaining = countdownSec;

  const timerId = window.setInterval(() => {
    if (cleaned) return;
    remaining -= 1;
    if (remaining > 0) {
      countEl.textContent = `T-${remaining}`;
    } else {
      window.clearInterval(timerId);
      countEl.textContent = 'DETONATION';
      titleEl.textContent = '☢ IMPACT CONFIRMED · FALLOUT ACTIVE';
      abortBtn.textContent = 'RESTORE DESKTOP (ESC)';
      wrapper.style.pointerEvents = 'none';
      abortBtn.style.pointerEvents = 'auto';
      hud.style.position = 'fixed';
      hud.style.top = '18px';
      hud.style.left = '50%';
      hud.style.transform = 'translateX(-50%)';
      hud.style.padding = '12px 20px';
      countEl.style.fontSize = '16px';
      countEl.style.margin = '4px 0 8px';
      startBlastCanvas();
    }
  }, 1000);

  const startBlastCanvas = () => {
    if (cleaned) return;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    // Screen tremor on body
    const shakeStyle = addManagedStyle(`
      @keyframes novaosSudoNukeShake {
        0%, 100% { transform: translate(0, 0) rotate(0deg); }
        15% { transform: translate(-10px, 6px) rotate(-0.6deg); }
        30% { transform: translate(11px, -8px) rotate(0.7deg); }
        45% { transform: translate(-8px, -6px) rotate(-0.4deg); }
        60% { transform: translate(9px, 7px) rotate(0.5deg); }
        75% { transform: translate(-6px, 4px) rotate(-0.3deg); }
      }
    `);
    document.body.style.animation = 'novaosSudoNukeShake 0.42s ease-in-out 4';
    window.setTimeout(() => {
      if (!cleaned) document.body.style.animation = '';
      shakeStyle?.remove();
    }, 1800);

    const cx = canvas.width / 2;
    const cy = canvas.height * 0.62;
    const startTs = performance.now();

    interface Ember {
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      alpha: number;
      hue: number;
    }

    const embers: Ember[] = Array.from({ length: 160 }, () => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 6.5;
      return {
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - Math.random() * 3.5,
        r: 1.5 + Math.random() * 4.5,
        alpha: 0.75 + Math.random() * 0.25,
        hue: 12 + Math.random() * 34,
      };
    });

    const tick = (nowTs: number) => {
      if (cleaned) return;
      const elapsed = (nowTs - startTs) / 1000;
      ctx2d.clearRect(0, 0, canvas.width, canvas.height);

      // Initial blinding flash
      if (elapsed < 1.1) {
        const flashAlpha = Math.max(0, 1 - elapsed / 1.1) * 0.92;
        ctx2d.fillStyle = `rgba(255, 245, 225, ${flashAlpha})`;
        ctx2d.fillRect(0, 0, canvas.width, canvas.height);
      } else {
        const hazeAlpha = Math.min(0.32, (elapsed - 1.1) * 0.18);
        ctx2d.fillStyle = `rgba(45, 14, 8, ${hazeAlpha})`;
        ctx2d.fillRect(0, 0, canvas.width, canvas.height);
      }

      // Expanding shockwave ring
      const ringRadius = elapsed * Math.max(canvas.width, canvas.height) * 0.85;
      if (ringRadius < Math.max(canvas.width, canvas.height) * 1.4) {
        const ringAlpha = Math.max(0, 0.8 - elapsed * 0.45);
        ctx2d.beginPath();
        ctx2d.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx2d.strokeStyle = `rgba(255, 180, 90, ${ringAlpha})`;
        ctx2d.lineWidth = Math.max(2, 18 - elapsed * 8);
        ctx2d.stroke();
      }

      // Rising mushroom stem + cap glow
      const stemH = Math.min(canvas.height * 0.44, elapsed * 130);
      const capY = cy - stemH;
      const capR = Math.min(180, 45 + elapsed * 48);

      const stemGrad = ctx2d.createLinearGradient(cx, cy, cx, capY);
      stemGrad.addColorStop(0, 'rgba(251, 146, 60, 0.55)');
      stemGrad.addColorStop(1, 'rgba(239, 68, 68, 0.45)');
      ctx2d.fillStyle = stemGrad;
      ctx2d.beginPath();
      ctx2d.moveTo(cx - 26, cy);
      ctx2d.lineTo(cx + 26, cy);
      ctx2d.lineTo(cx + 16, capY);
      ctx2d.lineTo(cx - 16, capY);
      ctx2d.closePath();
      ctx2d.fill();

      const capGrad = ctx2d.createRadialGradient(cx, capY, 10, cx, capY, capR * 1.3);
      capGrad.addColorStop(0, 'rgba(255, 237, 213, 0.9)');
      capGrad.addColorStop(0.45, 'rgba(249, 115, 22, 0.72)');
      capGrad.addColorStop(1, 'rgba(127, 29, 29, 0)');
      ctx2d.fillStyle = capGrad;
      ctx2d.beginPath();
      ctx2d.ellipse(cx, capY, capR * 1.25, capR * 0.72, 0, 0, Math.PI * 2);
      ctx2d.fill();

      // Embers
      for (const em of embers) {
        em.x += em.vx;
        em.y += em.vy;
        em.vy += 0.03;
        if (em.y > canvas.height + 20) {
          em.y = -10;
          em.x = Math.random() * canvas.width;
          em.vy = 1 + Math.random() * 2;
        }
        ctx2d.fillStyle = `hsla(${em.hue}, 95%, 62%, ${em.alpha * 0.85})`;
        ctx2d.beginPath();
        ctx2d.arc(em.x, em.y, em.r, 0, Math.PI * 2);
        ctx2d.fill();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
  };

  registerCleanup(() => {
    cleaned = true;
    window.clearInterval(timerId);
    if (rafId) window.cancelAnimationFrame(rafId);
    document.body.style.animation = '';
    wrapper.remove();
  });

  return `Thermonuclear strike countdown armed (T-${countdownSec}s) on ${targetLabel}. Press ESC or click Restore to clear.`;
}

function runDesktopFx(action: SudoDesktopFxAction): string {
  if (action.fx === 'clear_all') {
    const cleared = clearAllSudoEffects();
    return `Cleared ${cleared} active $Sudo effect(s). Desktop restored.`;
  }

  const stage = ensureStage();
  if (!stage) return 'No DOM stage available.';
  const durationMs = Math.max(2500, Math.min(45000, action.durationMs ?? 16000));

  if (action.fx === 'matrix_rain') {
    const canvas = document.createElement('canvas');
    canvas.style.position = 'fixed';
    canvas.style.inset = '0';
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    canvas.style.opacity = '0.78';
    canvas.style.pointerEvents = 'none';
    stage.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const cols = Math.floor(canvas.width / 16);
    const drops = Array.from({ length: cols }, () => Math.floor(Math.random() * -30));
    const glyphs = '0123456789ABCDEF$SUDOアイウエオカキクケコ';
    let timer = 0;

    const draw = () => {
      if (!ctx) return;
      ctx.fillStyle = 'rgba(2, 6, 12, 0.14)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#34d399';
      ctx.font = '14px monospace';
      for (let i = 0; i < drops.length; i++) {
        const ch = glyphs[Math.floor(Math.random() * glyphs.length)];
        ctx.fillText(ch, i * 16, drops[i] * 16);
        if (drops[i] * 16 > canvas.height && Math.random() > 0.975) {
          drops[i] = 0;
        }
        drops[i]++;
      }
    };
    timer = window.setInterval(draw, 42);
    const cleanup = () => {
      window.clearInterval(timer);
      canvas.remove();
    };
    registerCleanup(cleanup);
    window.setTimeout(() => {
      if (activeCleanupCallbacks.has(cleanup)) {
        cleanup();
        activeCleanupCallbacks.delete(cleanup);
      }
    }, durationMs);
    return `Matrix Digital Rain overlay active (${Math.round(durationMs / 1000)}s).`;
  }

  if (action.fx === 'confetti') {
    const canvas = document.createElement('canvas');
    canvas.style.position = 'fixed';
    canvas.style.inset = '0';
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    canvas.style.pointerEvents = 'none';
    stage.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const colors = ['#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa', '#fb7185'];
    const pieces = Array.from({ length: 180 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * -canvas.height,
      w: 6 + Math.random() * 8,
      h: 4 + Math.random() * 6,
      vy: 2.5 + Math.random() * 4.5,
      vx: (Math.random() - 0.5) * 3,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    let raf = 0;
    const tick = () => {
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        if (p.y > canvas.height + 20) {
          p.y = -10;
          p.x = Math.random() * canvas.width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    const cleanup = () => {
      if (raf) window.cancelAnimationFrame(raf);
      canvas.remove();
    };
    registerCleanup(cleanup);
    window.setTimeout(() => {
      if (activeCleanupCallbacks.has(cleanup)) {
        cleanup();
        activeCleanupCallbacks.delete(cleanup);
      }
    }, Math.min(durationMs, 12000));
    return 'Confetti cannon burst deployed across desktop.';
  }

  if (action.fx === 'earthquake') {
    addManagedStyle(`
      @keyframes novaosSudoQuake {
        0%, 100% { transform: translate(0, 0); }
        20% { transform: translate(-7px, 5px); }
        40% { transform: translate(8px, -6px); }
        60% { transform: translate(-6px, -4px); }
        80% { transform: translate(6px, 5px); }
      }
    `);
    document.body.style.animation = 'novaosSudoQuake 0.16s infinite';
    const cleanup = () => {
      document.body.style.animation = '';
    };
    registerCleanup(cleanup);
    window.setTimeout(() => {
      if (activeCleanupCallbacks.has(cleanup)) {
        cleanup();
        activeCleanupCallbacks.delete(cleanup);
      }
    }, Math.min(durationMs, 6500));
    return 'Seismic tremor pulse active across NovaOS desktop.';
  }

  if (action.fx === 'glitch') {
    addManagedStyle(`
      @keyframes novaosSudoGlitch {
        0%, 100% { filter: none; transform: skewX(0deg); }
        15% { filter: hue-rotate(90deg) contrast(1.6); transform: skewX(2deg); }
        30% { filter: invert(0.85) saturate(2.4); transform: translateX(-4px); }
        45% { filter: hue-rotate(-110deg) brightness(1.2); transform: skewX(-2deg); }
        60% { filter: contrast(1.3); transform: translateX(3px); }
      }
    `);
    document.body.style.animation = 'novaosSudoGlitch 0.45s steps(2) infinite';
    const cleanup = () => {
      document.body.style.animation = '';
      document.body.style.filter = '';
    };
    registerCleanup(cleanup);
    window.setTimeout(() => {
      if (activeCleanupCallbacks.has(cleanup)) {
        cleanup();
        activeCleanupCallbacks.delete(cleanup);
      }
    }, Math.min(durationMs, 9000));
    return 'Glitch scanline distortion active.';
  }

  if (action.fx === 'rainbow_rgb' || action.fx === 'neon_overdrive') {
    addManagedStyle(`
      @keyframes novaosSudoRainbow {
        0% { filter: hue-rotate(0deg) saturate(1.45); }
        100% { filter: hue-rotate(360deg) saturate(1.45); }
      }
    `);
    document.documentElement.style.animation =
      action.fx === 'rainbow_rgb'
        ? 'novaosSudoRainbow 4s linear infinite'
        : 'none';
    if (action.fx === 'neon_overdrive') {
      document.documentElement.style.filter = 'saturate(1.75) contrast(1.15)';
    }
    const cleanup = () => {
      document.documentElement.style.animation = '';
      document.documentElement.style.filter = '';
    };
    registerCleanup(cleanup);
    return `${action.fx === 'rainbow_rgb' ? 'Rainbow RGB cycle' : 'Neon Overdrive'} enabled (ESC to reset).`;
  }

  if (action.fx === 'gravity_chaos') {
    const wins = Array.from(document.querySelectorAll<HTMLElement>('[data-window-id]'));
    wins.forEach((winEl, i) => {
      const deg = ((i % 2 === 0 ? 1 : -1) * (3 + (i % 4) * 2)).toFixed(1);
      const dy = (10 + (i % 3) * 14).toFixed(0);
      winEl.style.transition = 'transform 0.7s cubic-bezier(0.22, 1, 0.36, 1)';
      winEl.style.transform = `translateY(${dy}px) rotate(${deg}deg)`;
    });
    registerCleanup(() => {
      document.querySelectorAll<HTMLElement>('[data-window-id]').forEach((winEl) => {
        winEl.style.transform = '';
      });
    });
    return `Zero-gravity tilt applied to ${wins.length} open window(s). Press ESC to restore.`;
  }

  if (action.fx === 'bsod') {
    const bsod = document.createElement('div');
    bsod.style.position = 'fixed';
    bsod.style.inset = '0';
    bsod.style.zIndex = '9999';
    bsod.style.pointerEvents = 'auto';
    bsod.style.background = '#0050c8';
    bsod.style.color = '#ffffff';
    bsod.style.display = 'flex';
    bsod.style.flexDirection = 'column';
    bsod.style.justifyContent = 'center';
    bsod.style.padding = '12vw';
    bsod.style.fontFamily = 'ui-sans-serif, system-ui, sans-serif';
    bsod.innerHTML = `
      <div style="font-size: 84px; font-weight: 300; line-height: 1; margin-bottom: 24px;">:(</div>
      <div style="font-size: 22px; font-weight: 500; max-width: 680px; line-height: 1.45;">
        ${action.accentText || 'Your NovaOS workstation ran into a $Sudo kernel override and is collecting root telemetry.'}
      </div>
      <div style="margin-top: 24px; font-family: monospace; font-size: 13px; opacity: 0.88;">
        STOP CODE: SUDO_ROOT_OVERRIDE_EXECUTED
      </div>
      <button type="button" id="novaos-bsod-dismiss" style="margin-top: 32px; width: fit-content; padding: 10px 18px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.4); background: rgba(255,255,255,0.14); color: #fff; font-weight: 600; font-size: 13px; cursor: pointer;">
        Restore NovaOS Desktop (ESC)
      </button>
    `;
    stage.appendChild(bsod);
    const btn = bsod.querySelector<HTMLButtonElement>('#novaos-bsod-dismiss');
    if (btn) btn.onclick = () => clearAllSudoEffects();
    registerCleanup(() => bsod.remove());
    return 'Simulated Kernel Panic BSOD screen displayed. Click Restore or press ESC.';
  }

  return `Desktop FX (${action.fx}) completed.`;
}

function injectIntoSameOriginBrowserFrame(
  iframe: HTMLIFrameElement,
  action: SudoBrowserInjectAction
): { ok: boolean; updatedCount: number; url: string; note: string } {
  const frameTitleOrSrc = `${iframe.title || ''} ${iframe.src || ''}`;
  try {
    const win = iframe.contentWindow as (Window & Record<string, any>) | null;
    const doc = iframe.contentDocument;
    if (!win || !doc || !doc.body) {
      return {
        ok: false,
        updatedCount: 0,
        url: frameTitleOrSrc,
        note: 'Frame has no accessible document body.',
      };
    }

    let updatedCount = 0;

    // 1. Apply structured points injection if pointsDelta or pointsSet was specified
    if (typeof action.pointsDelta === 'number' || typeof action.pointsSet === 'number') {
      const delta = typeof action.pointsDelta === 'number' ? action.pointsDelta : 0;
      const targetExact = typeof action.pointsSet === 'number' ? action.pointsSet : null;

      // Persistent booster state inside proxied page window
      win.__novaosSudoPointsBoost = (win.__novaosSudoPointsBoost || 0) + delta;

      const selectors = [
        '[data-functional-selector*="score" i]',
        '[data-functional-selector*="points" i]',
        '[class*="score" i]',
        '[class*="points" i]',
        '[id*="score" i]',
        '[id*="points" i]',
      ].join(',');

      const candidates = Array.from(doc.querySelectorAll<HTMLElement>(selectors));
      const touched = new Set<HTMLElement>();

      const bumpElement = (el: HTMLElement) => {
        if (touched.has(el)) return;
        const text = (el.textContent || '').trim();
        const numMatch = text.match(/(-?\d[\d,]*)/);
        if (numMatch && el.children.length <= 2 && text.length < 40) {
          const currentVal = parseInt(numMatch[1].replace(/,/g, ''), 10);
          if (!Number.isNaN(currentVal)) {
            const nextVal = targetExact !== null ? targetExact : currentVal + delta;
            el.textContent = text.replace(numMatch[1], nextVal.toLocaleString());
            el.dataset.novaosSudoBoosted = '1';
            touched.add(el);
            updatedCount++;
          }
        }
      };

      candidates.forEach(bumpElement);

      // Update numeric localStorage / sessionStorage score keys if present
      try {
        for (let i = 0; i < win.localStorage.length; i++) {
          const key = win.localStorage.key(i);
          if (key && /score|points|total/i.test(key)) {
            const raw = win.localStorage.getItem(key);
            if (raw && /^\d+$/.test(raw.trim())) {
              const cur = parseInt(raw.trim(), 10);
              win.localStorage.setItem(
                key,
                String(targetExact !== null ? targetExact : cur + delta)
              );
              updatedCount++;
            }
          }
        }
      } catch {
        // ignore storage restrictions
      }

      // Mount clean HUD badge inside proxied page confirming root points injection
      const prevHud = doc.getElementById('novaos-sudo-inject-hud');
      prevHud?.remove();
      const hud = doc.createElement('div');
      hud.id = 'novaos-sudo-inject-hud';
      hud.style.cssText =
        'position:fixed;bottom:14px;right:14px;z-index:2147483647;padding:8px 13px;border-radius:10px;background:rgba(15,23,42,0.92);border:1px solid rgba(52,211,153,0.7);color:#ecfdf5;font:600 12px/1.3 ui-monospace,monospace;box-shadow:0 10px 30px rgba(0,0,0,0.45);pointer-events:auto;';
      hud.textContent =
        action.bannerText ||
        (targetExact !== null
          ? `$Sudo Root Inject · Score set to ${targetExact.toLocaleString()}`
          : `$Sudo Root Inject · +${delta.toLocaleString()} pts applied`);
      doc.body.appendChild(hud);
    }

    // 2. Execute any Gemini-generated safe DOM script inside proxied tab
    if (action.injectScript && action.injectScript.trim()) {
      try {
        const fn = new win.Function('doc', 'win', action.injectScript);
        fn(doc, win);
        updatedCount++;
      } catch {
        // ignore syntax/runtime differences on target site
      }
    }

    return {
      ok: true,
      updatedCount,
      url: frameTitleOrSrc,
      note:
        updatedCount > 0
          ? `Injected root payload into Nova Surf tab (${updatedCount} target(s) updated).`
          : 'Armed page HUD inside active Nova Surf tab (waiting for live scoreboard nodes).',
    };
  } catch {
    return {
      ok: false,
      updatedCount: 0,
      url: frameTitleOrSrc,
      note: 'Cross-origin frame blocked direct DOM access (enable Nova Surf 512-bit Proxy for full injection).',
    };
  }
}

function runBrowserInject(action: SudoBrowserInjectAction): string {
  if (typeof document === 'undefined') return 'Browser DOM unavailable.';

  const frames = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe'));
  const hint = (action.targetHint || '').trim().toLowerCase();

  const matchingFrames = hint
    ? frames.filter(
        (f) =>
          (f.title || '').toLowerCase().includes(hint) ||
          (f.src || '').toLowerCase().includes(hint)
      )
    : frames;

  const targets = matchingFrames.length > 0 ? matchingFrames : frames;

  if (targets.length === 0) {
    if (action.openUrlIfNone && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('novaos:open-app', { detail: { appId: 'browser' } })
      );
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('novaos:sudo-browser-navigate', {
            detail: { url: action.openUrlIfNone },
          })
        );
      }, 150);
    }

    // Also render a crisp OS-wide confirmation toast banner in #novaos-sudo-stage
    const stage = ensureStage();
    if (stage && (action.pointsDelta || action.pointsSet || action.bannerText)) {
      const toast = document.createElement('div');
      toast.style.cssText =
        'position:fixed;bottom:64px;right:18px;z-index:9996;padding:12px 16px;border-radius:12px;background:rgba(15,23,42,0.95);border:1px solid rgba(52,211,153,0.65);color:#ecfdf5;font:600 12px/1.4 ui-monospace,monospace;box-shadow:0 16px 40px rgba(0,0,0,0.55);pointer-events:auto;';
      const ptsLabel =
        typeof action.pointsDelta === 'number'
          ? `+${action.pointsDelta.toLocaleString()} pts`
          : typeof action.pointsSet === 'number'
          ? `${action.pointsSet.toLocaleString()} pts`
          : 'Payload ready';
      toast.textContent = `$Sudo Browser Injector: ${action.label || ptsLabel} (Open ${
        hint || 'the site'
      } in Nova Surf Proxied tab to apply live to page DOM)`;
      stage.appendChild(toast);
      registerCleanup(() => toast.remove());
      window.setTimeout(() => toast.remove(), 7000);
    }

    window.dispatchEvent(
      new CustomEvent('novaos:sudo-browser-inject', { detail: action })
    );
    return `No active Nova Surf web tab open yet${
      action.openUrlIfNone ? ` — launched Nova Surf to ${action.openUrlIfNone}` : ''
    }. Open a proxied tab to apply live DOM injection.`;
  }

  const results = targets.map((f) => injectIntoSameOriginBrowserFrame(f, action));
  const okCount = results.filter((r) => r.ok).length;
  window.dispatchEvent(
    new CustomEvent('novaos:sudo-browser-inject', {
      detail: { ...action, results },
    })
  );

  if (okCount > 0) {
    return results
      .filter((r) => r.ok)
      .map((r) => r.note)
      .join(' ');
  }
  return results.map((r) => r.note).join(' ');
}

function runAppControl(action: SudoAppControlAction): string {
  if (typeof window === 'undefined') return 'Window environment unavailable.';

  switch (action.operation) {
    case 'open_app': {
      if (!action.appId) return 'No appId provided.';
      window.dispatchEvent(
        new CustomEvent('novaos:open-app', { detail: { appId: action.appId } })
      );
      return `Launched NovaOS app "${action.appId}".`;
    }
    case 'close_all_windows': {
      window.dispatchEvent(new CustomEvent('novaos:sudo-close-all'));
      return 'Closed all open desktop windows.';
    }
    case 'set_theme': {
      const nextTheme = action.theme === 'light' ? 'light' : 'dark';
      window.dispatchEvent(
        new CustomEvent('novaos:sudo-set-theme', { detail: { theme: nextTheme } })
      );
      return `Switched NovaOS theme to ${nextTheme}.`;
    }
    case 'open_url': {
      if (!action.url) return 'No URL provided.';
      window.dispatchEvent(
        new CustomEvent('novaos:open-app', { detail: { appId: 'browser' } })
      );
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('novaos:sudo-browser-navigate', {
            detail: { url: action.url },
          })
        );
      }, 150);
      return `Navigated Nova Surf to ${action.url}.`;
    }
    case 'create_note': {
      const title = (action.noteTitle || 'Sudo_Output.doc').slice(0, 60);
      const body = action.noteBody || '';
      const created = fileSystem.saveFile({
        name: title,
        type: 'doc',
        folder: 'Documents',
        size: `${Math.max(1, Math.ceil(body.length / 1024))} KB`,
        content: { title, body: `<pre>${body}</pre>` },
      });
      return `Saved document "${created.name}" to NovaOS File Explorer.`;
    }
    case 'game_boost': {
      window.dispatchEvent(
        new CustomEvent('novaos:sudo-game-boost', {
          detail: {
            target: action.boostTarget || 'all',
            amount: action.boostAmount ?? 10000,
          },
        })
      );
      return `Broadcast game boost (+${(action.boostAmount ?? 10000).toLocaleString()}) to active NovaOS games.`;
    }
    default:
      return 'Completed app control step.';
  }
}

function runCustomScript(action: SudoCustomScriptAction): string {
  const stage = ensureStage();
  if (!stage) return 'No DOM stage available.';
  const code = String(action.code || '').trim();
  if (!code) return 'Empty custom script.';

  const localTimers: number[] = [];
  const localRafs: number[] = [];
  const localEls: HTMLElement[] = [];

  const api = {
    stage,
    createOverlay: (styles?: Partial<CSSStyleDeclaration>) => {
      const el = document.createElement('div');
      Object.assign(el.style, {
        position: 'fixed',
        inset: '0',
        pointerEvents: 'none',
        ...styles,
      });
      stage.appendChild(el);
      localEls.push(el);
      return el;
    },
    setInterval: (fn: () => void, ms: number) => {
      const id = window.setInterval(fn, ms);
      localTimers.push(id);
      return id;
    },
    setTimeout: (fn: () => void, ms: number) => {
      const id = window.setTimeout(fn, ms);
      localTimers.push(id);
      return id;
    },
    requestAnimationFrame: (fn: FrameRequestCallback) => {
      const id = window.requestAnimationFrame(fn);
      localRafs.push(id);
      return id;
    },
    onCleanup: (fn: () => void) => {
      registerCleanup(fn);
    },
  };

  try {
    const fn = new Function('stage', 'api', 'clearAll', code);
    fn(stage, api, clearAllSudoEffects);

    const cleanup = () => {
      localTimers.forEach((id) => {
        window.clearInterval(id);
        window.clearTimeout(id);
      });
      localRafs.forEach((id) => window.cancelAnimationFrame(id));
      localEls.forEach((el) => el.remove());
    };
    registerCleanup(cleanup);

    if (action.durationMs && action.durationMs > 0) {
      window.setTimeout(() => {
        if (activeCleanupCallbacks.has(cleanup)) {
          cleanup();
          activeCleanupCallbacks.delete(cleanup);
        }
      }, Math.min(45000, action.durationMs));
    }

    return `Executed AI custom payload: ${action.label}`;
  } catch (err: any) {
    return `Custom payload error: ${err?.message || 'Execution failed'}`;
  }
}

export function collectSudoContextSnapshot(): SudoContextSnapshot {
  let isAdmin = false;
  let isGuest = false;
  try {
    isAdmin = localStorage.getItem('novaos_messages_admin') === 'true';
    isGuest = localStorage.getItem('novaos_guest_mode') === 'true';
  } catch {
    // ignore storage access issues
  }

  const frames =
    typeof document !== 'undefined'
      ? Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe'))
      : [];
  const winCount =
    typeof document !== 'undefined'
      ? document.querySelectorAll('[data-window-id]').length
      : 0;

  return {
    isAdmin,
    isGuest,
    openWindowsCount: winCount,
    openBrowserUrls: frames.map((f) => ({
      title: f.title || 'Tab',
      url: f.src || '',
    })),
  };
}

async function runShopControl(action: SudoShopControlAction): Promise<string> {
  if (typeof window === 'undefined') return 'Shop runtime requires browser context.';

  try {
    if (action.operation === 'open_shop') {
      window.dispatchEvent(new CustomEvent('novaos:open-app', { detail: { appId: 'shop' } }));
      return 'Launched Shop storefront window.';
    }
    if (action.operation === 'restock_all') {
      const res = await fetch('/api/shop/admin/restock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({ delta: action.delta ?? 15 }),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.state) broadcastShopUpdate(data.state as ShopState);
      window.dispatchEvent(new CustomEvent('novaos:open-app', { detail: { appId: 'shop' } }));
      return res.ok
        ? `Restocked Shop tee shirts (+${data.unitsAdded ?? action.delta ?? 15} units).`
        : data?.error || 'Shop restock failed.';
    }

    window.dispatchEvent(new CustomEvent('novaos:open-app', { detail: { appId: 'shop' } }));
    return 'Shop storefront updated.';
  } catch (err: any) {
    return `Shop control error: ${err?.message || 'Request failed'}`;
  }
}

export async function executeSudoPlan(
  plan: SudoExecutionPlan,
  onNotify?: (msg: string, type?: 'info' | 'success') => void
): Promise<SudoExecutionReport> {
  const details: string[] = [];
  let executedCount = 0;

  for (const action of plan.actions || []) {
    executedCount++;
    if (action.type === 'nuke') {
      sound.playNotification();
      details.push(launchNukeSequence(action));
    } else if (action.type === 'desktop_fx') {
      sound.playClick();
      details.push(runDesktopFx(action));
    } else if (action.type === 'browser_inject') {
      sound.playNotification();
      details.push(runBrowserInject(action));
    } else if (action.type === 'app_control') {
      sound.playClick();
      details.push(runAppControl(action));
    } else if (action.type === 'shop_control') {
      sound.playNotification();
      details.push(await runShopControl(action as SudoShopControlAction));
    } else if (action.type === 'custom_script') {
      sound.playClick();
      details.push(runCustomScript(action));
    } else if (action.type === 'server_action') {
      if (action.operation !== 'none') {
        details.push(`Server action executed: ${action.operation}`);
      }
    }
  }

  if (onNotify) {
    onNotify(`$Sudo: ${plan.intentSummary}`, 'success');
  }

  return {
    executedCount,
    details,
    activeFxCount: getActiveSudoFxCount(),
  };
}
