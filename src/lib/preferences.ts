import type { Preferences, ThemeName } from './types';

export const PREFERENCES_KEY = 'lorune.preferences.v1';
export const WORKSPACES_KEY = 'lorune.workspaces.v1';
export const LAST_DOCUMENT_KEY = 'lorune.lastDocument.v1';
const LEGACY_LAST_WORKSPACE_KEY = 'lorune.lastWorkspace.v1';

export const SIDEBAR_WIDTH_DEFAULT = 252;
export const SIDEBAR_WIDTH_MIN = 200;
export const SIDEBAR_WIDTH_MAX = 480;
export const AI_WIDTH_DEFAULT = 360;
export const AI_WIDTH_MIN = 300;
export const AI_WIDTH_MAX = 560;
/** The document column keeps at least this much room when panels are resized. */
export const MAIN_MIN_WIDTH = 360;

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
  sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
  aiWidth: AI_WIDTH_DEFAULT,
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

function clampWidth(value: number, fallback: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function clampSidebarWidth(value: number): number {
  return clampWidth(value, SIDEBAR_WIDTH_DEFAULT, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX);
}

export function clampAiWidth(value: number): number {
  return clampWidth(value, AI_WIDTH_DEFAULT, AI_WIDTH_MIN, AI_WIDTH_MAX);
}

/**
 * Shrink visible panels when the window is too narrow for their preferred
 * widths. The assistant gives way first, then the sidebar; never below their
 * minimums, and never with a negative allowance.
 */
export function fitPanelWidths(
  sidebarWidth: number,
  aiWidth: number,
  viewportWidth: number,
  sidebarVisible: boolean,
  aiVisible: boolean,
): { sidebarWidth: number; aiWidth: number } {
  let sidebar = clampSidebarWidth(sidebarWidth);
  let ai = clampAiWidth(aiWidth);
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return { sidebarWidth: sidebar, aiWidth: ai };
  }
  const allowance = Math.max(0, viewportWidth - MAIN_MIN_WIDTH);
  let overflow = (sidebarVisible ? sidebar : 0) + (aiVisible ? ai : 0) - allowance;
  if (overflow <= 0) return { sidebarWidth: sidebar, aiWidth: ai };

  if (aiVisible) {
    const cut = Math.min(overflow, ai - AI_WIDTH_MIN);
    ai -= cut;
    overflow -= cut;
  }
  if (overflow > 0 && sidebarVisible) {
    const cut = Math.min(overflow, sidebar - SIDEBAR_WIDTH_MIN);
    sidebar -= cut;
    overflow -= cut;
  }
  return { sidebarWidth: sidebar, aiWidth: ai };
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
    sidebarWidth: clampSidebarWidth(source.sidebarWidth ?? DEFAULT_PREFERENCES.sidebarWidth),
    aiWidth: clampAiWidth(source.aiWidth ?? DEFAULT_PREFERENCES.aiWidth),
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
  root.style.setProperty('--sidebar-w', `${clampSidebarWidth(preferences.sidebarWidth ?? SIDEBAR_WIDTH_DEFAULT)}px`);
  root.style.setProperty('--ai-w', `${clampAiWidth(preferences.aiWidth ?? AI_WIDTH_DEFAULT)}px`);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#161616' : '#ffffff');
  return resolved;
}

/**
 * Folders are additive: every entry stays visible in the sidebar at once.
 * The legacy single-folder key is migrated on first read.
 */
export function readWorkspacePaths(): string[] {
  try {
    const storage = safeStorage();
    if (!storage) return [];
    const raw = storage.getItem(WORKSPACES_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return [...new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0))];
    }
    const legacy = storage.getItem(LEGACY_LAST_WORKSPACE_KEY);
    return legacy ? [legacy] : [];
  } catch {
    return [];
  }
}

export function rememberWorkspacePaths(paths: string[]): void {
  try {
    const storage = safeStorage();
    if (!storage) return;
    storage.setItem(WORKSPACES_KEY, JSON.stringify([...new Set(paths)]));
    storage.removeItem(LEGACY_LAST_WORKSPACE_KEY);
  } catch {
    // A failed preference write should never block opening a folder.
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
