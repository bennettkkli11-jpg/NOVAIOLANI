const CORS_ENABLED_SCRIPT_ORIGIN_RE = /^https:\/\/apis\.google\.com\//i;

let installed = false;

function applyCorsIfEligible(scriptEl: HTMLScriptElement, rawSrc: unknown): void {
  if (typeof rawSrc !== 'string') return;
  const trimmed = rawSrc.trim();
  if (!trimmed) return;
  if (CORS_ENABLED_SCRIPT_ORIGIN_RE.test(trimmed) && !scriptEl.getAttribute('crossorigin')) {
    scriptEl.crossOrigin = 'anonymous';
  }
}

/**
 * Ensures dynamically injected CORS-enabled Google scripts (such as Firebase Auth's gapi loader)
 * carry `crossOrigin="anonymous"` so browser errors never collapse into opaque `"Script error."` events,
 * and prevents opaque zero-context external script errors from propagating uncaught.
 */
export function installScriptCorsGuard(): void {
  if (installed || typeof window === 'undefined' || typeof HTMLScriptElement === 'undefined') {
    return;
  }
  installed = true;

  try {
    const srcDescriptor = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
    if (srcDescriptor?.set && srcDescriptor?.get) {
      const origSet = srcDescriptor.set;
      const origGet = srcDescriptor.get;
      Object.defineProperty(HTMLScriptElement.prototype, 'src', {
        configurable: true,
        enumerable: srcDescriptor.enumerable ?? true,
        get() {
          return origGet.call(this);
        },
        set(val: string) {
          applyCorsIfEligible(this as HTMLScriptElement, val);
          return origSet.call(this, val);
        },
      });
    }

    const origSetAttr = HTMLScriptElement.prototype.setAttribute;
    HTMLScriptElement.prototype.setAttribute = function (name: string, value: string) {
      if (String(name).toLowerCase() === 'src') {
        applyCorsIfEligible(this as HTMLScriptElement, value);
      }
      return origSetAttr.call(this, name, value);
    };
  } catch {
    // Best-effort enhancement; continue normally if prototype properties are sealed
  }

  // Prevent opaque zero-detail cross-origin third-party "Script error." events from bubbling uncaught
  window.addEventListener(
    'error',
    (event: ErrorEvent) => {
      const isOpaqueCrossOriginScriptError =
        event.message === 'Script error.' &&
        !event.filename &&
        event.lineno === 0 &&
        event.colno === 0 &&
        event.error == null;

      if (isOpaqueCrossOriginScriptError) {
        event.preventDefault();
      }
    },
    true
  );
}
