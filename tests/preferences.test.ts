import { describe, expect, it } from 'vitest';
import {
  AI_WIDTH_DEFAULT,
  AI_WIDTH_MAX,
  AI_WIDTH_MIN,
  DEFAULT_PREFERENCES,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  clampAiWidth,
  clampSidebarWidth,
  fitPanelWidths,
  parsePreferences,
} from '../src/lib/preferences';

describe('panel width preferences', () => {
  it('defaults to the original sidebar and assistant widths', () => {
    expect(SIDEBAR_WIDTH_DEFAULT).toBe(252);
    expect(AI_WIDTH_DEFAULT).toBe(360);
    expect(DEFAULT_PREFERENCES.sidebarWidth).toBe(SIDEBAR_WIDTH_DEFAULT);
    expect(DEFAULT_PREFERENCES.aiWidth).toBe(AI_WIDTH_DEFAULT);
    expect(parsePreferences({}).sidebarWidth).toBe(SIDEBAR_WIDTH_DEFAULT);
    expect(parsePreferences({}).aiWidth).toBe(AI_WIDTH_DEFAULT);
  });

  it('clamps bad values and keeps valid persisted values', () => {
    expect(clampSidebarWidth(120)).toBe(SIDEBAR_WIDTH_MIN);
    expect(clampSidebarWidth(9999)).toBe(SIDEBAR_WIDTH_MAX);
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_WIDTH_DEFAULT);
    expect(clampSidebarWidth(320.6)).toBe(321);
    expect(clampAiWidth(10)).toBe(AI_WIDTH_MIN);
    expect(clampAiWidth(9999)).toBe(AI_WIDTH_MAX);
    expect(clampAiWidth(Number.NaN)).toBe(AI_WIDTH_DEFAULT);

    const parsed = parsePreferences({ sidebarWidth: 340, aiWidth: 420, fontSize: 99 });
    expect(parsed.sidebarWidth).toBe(340);
    expect(parsed.aiWidth).toBe(420);
    expect(parsed.fontSize).toBe(24);
    expect(parsePreferences({ sidebarWidth: 'wide', aiWidth: -3 })).toMatchObject({
      sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
      aiWidth: AI_WIDTH_MIN,
    });
  });

  it('leaves room by trimming the assistant first when both panels are visible', () => {
    expect(fitPanelWidths(480, 560, 1200, true, true)).toEqual({ sidebarWidth: 480, aiWidth: 360 });
    expect(fitPanelWidths(480, 560, 1000, true, true)).toEqual({ sidebarWidth: 340, aiWidth: 300 });
    expect(fitPanelWidths(480, 560, 1400, true, true)).toEqual({ sidebarWidth: 480, aiWidth: 560 });
  });

  it('never counts hidden panels and never goes below the minimum widths', () => {
    expect(fitPanelWidths(480, 560, 800, false, true)).toEqual({ sidebarWidth: 480, aiWidth: 440 });
    expect(fitPanelWidths(480, 560, 800, true, false)).toEqual({ sidebarWidth: 440, aiWidth: 560 });
    expect(fitPanelWidths(252, 360, 600, true, true)).toEqual({
      sidebarWidth: SIDEBAR_WIDTH_MIN,
      aiWidth: AI_WIDTH_MIN,
    });
  });
});
