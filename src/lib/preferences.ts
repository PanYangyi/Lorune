import type { Preferences, ThemeName } from './types';

export const PREFERENCES_KEY = 'jianmo.preferences.v1';
export const LAST_WORKSPACE_KEY = 'jianmo.lastWorkspace.v1';
export const LAST_DOCUMENT_KEY = 'jianmo.lastDocument.v1';

export interface LastDocumentHandle {
  root: string;
  relativePath: string;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  fontSize: 17,
  measure: 'comfortable',
  autoSave: true,
  sidebarOpen: true,
  aiOpen: false,
};

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Storage can be disabled in hardened webviews; the app still works for the session.
  }
  return null;
}

export function clampFontSize(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PREFERENCES.fontSize;
  return Math.min(24, Math.max(14, Math.round(value)));
}

export function parsePreferences(raw: unknown): Preferences {
  const source = raw && typeof raw === 'object' ? (raw as Partial<Preferences>) : {};
  const theme: ThemeName =
    source.theme === 'light' || source.theme === 'dark' || source.theme === 'system'
      ? source.theme
      : DEFAULT_PREFERENCES.theme;
  return {
    theme,
    fontSize: clampFontSize(source.fontSize ?? DEFAULT_PREFERENCES.fontSize),
    measure: source.measure === 'wide' ? 'wide' : 'comfortable',
    autoSave: typeof source.autoSave === 'boolean' ? source.autoSave : DEFAULT_PREFERENCES.autoSave,
    sidebarOpen:
      typeof source.sidebarOpen === 'boolean' ? source.sidebarOpen : DEFAULT_PREFERENCES.sidebarOpen,
    aiOpen: typeof source.aiOpen === 'boolean' ? source.aiOpen : DEFAULT_PREFERENCES.aiOpen,
  };
}

export function loadPreferences(): Preferences {
  const storage = safeStorage();
  if (!storage) return { ...DEFAULT_PREFERENCES };
  try {
    const raw = storage.getItem(PREFERENCES_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    return parsePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function persistPreferences(preferences: Preferences): void {
  safeStorage()?.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
}

export function resolveTheme(theme: ThemeName, systemPrefersDark: boolean): 'light' | 'dark' {
  if (theme === 'system') return systemPrefersDark ? 'dark' : 'light';
  return theme;
}

export function systemPrefersDark(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function applyAppearance(
  preferences: Preferences,
  prefersDark = systemPrefersDark(),
): 'light' | 'dark' {
  const resolved = resolveTheme(preferences.theme, prefersDark);
  if (typeof document === 'undefined') return resolved;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.measure = preferences.measure;
  root.style.setProperty('--editor-font-size', `${clampFontSize(preferences.fontSize)}px`);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#141917' : '#f5f1e8');
  return resolved;
}

export function readLastWorkspace(): string | null {
  try {
    return safeStorage()?.getItem(LAST_WORKSPACE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function rememberLastWorkspace(path: string): void {
  try {
    safeStorage()?.setItem(LAST_WORKSPACE_KEY, path);
  } catch {
    // A failed preference write should never block opening a folder.
  }
}

export function forgetLastWorkspace(): void {
  try {
    safeStorage()?.removeItem(LAST_WORKSPACE_KEY);
  } catch {
    // Best effort only.
  }
}

export function readLastDocument(): LastDocumentHandle | null {
  try {
    const raw = safeStorage()?.getItem(LAST_DOCUMENT_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<LastDocumentHandle>;
    if (typeof value.root !== 'string' || typeof value.relativePath !== 'string') return null;
    return { root: value.root, relativePath: value.relativePath };
  } catch {
    return null;
  }
}

export function rememberLastDocument(handle: LastDocumentHandle): void {
  try {
    safeStorage()?.setItem(LAST_DOCUMENT_KEY, JSON.stringify(handle));
  } catch {
    // Restoring the last tab is a convenience, never a prerequisite for opening a folder.
  }
}

export function forgetLastDocument(): void {
  try {
    safeStorage()?.removeItem(LAST_DOCUMENT_KEY);
  } catch {
    // Best effort only.
  }
}
