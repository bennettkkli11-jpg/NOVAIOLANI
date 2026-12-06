export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'novaos_theme_v1';

export interface ThemeTargetElement {
  classList: {
    remove: (...tokens: string[]) => void;
    add: (...tokens: string[]) => void;
  };
  dataset?: Record<string, string | undefined>;
  style?: {
    colorScheme?: string;
  };
}

export function normalizeThemeMode(value: unknown): ThemeMode {
  return value === 'light' ? 'light' : 'dark';
}

export function toggleThemeMode(current: ThemeMode): ThemeMode {
  return current === 'dark' ? 'light' : 'dark';
}

export function getStoredTheme(): ThemeMode {
  try {
    if (typeof localStorage !== 'undefined') {
      return normalizeThemeMode(localStorage.getItem(THEME_STORAGE_KEY));
    }
  } catch {
    // ignore storage errors
  }
  return 'dark';
}

export function applyRootThemeClasses(
  theme: ThemeMode,
  extraTargets: ThemeTargetElement[] = []
): ThemeMode {
  const next = normalizeThemeMode(theme);
  const opposite: ThemeMode = next === 'dark' ? 'light' : 'dark';

  const targets: ThemeTargetElement[] = [];
  if (typeof document !== 'undefined' && document.documentElement) {
    targets.push(document.documentElement as unknown as ThemeTargetElement);
  }
  for (const t of extraTargets) {
    if (t && !targets.includes(t)) {
      targets.push(t);
    }
  }

  for (const el of targets) {
    el.classList.remove(opposite);
    el.classList.add(next);
    if (el.dataset) {
      el.dataset.theme = next;
    }
    if (el.style) {
      el.style.colorScheme = next;
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    }
  } catch {
    // ignore storage errors
  }

  return next;
}
