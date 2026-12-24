<script lang="ts">
  import { onMount } from 'svelte';
  import {
    AI_WIDTH_MAX,
    AI_WIDTH_MIN,
    MAIN_MIN_WIDTH,
    SIDEBAR_WIDTH_MAX,
    SIDEBAR_WIDTH_MIN,
  } from '../preferences';
  import { app } from '../state/app.svelte';

  let { side }: { side: 'sidebar' | 'assistant' } = $props();

  const isSidebar = $derived(side === 'sidebar');
  const label = $derived(isSidebar ? '调整文件栏宽度' : '调整 AI 助手宽度');
  const current = $derived(isSidebar ? app.preferences.sidebarWidth : app.preferences.aiWidth);
  const min = $derived(isSidebar ? SIDEBAR_WIDTH_MIN : AI_WIDTH_MIN);
  const max = $derived(isSidebar ? SIDEBAR_WIDTH_MAX : AI_WIDTH_MAX);

  let dragging = $state(false);
  let startX = 0;
  let startWidth = 0;

  function widthLimit(): number {
    const viewport = typeof window === 'undefined' ? 0 : window.innerWidth;
    const other = isSidebar
      ? app.preferences.aiOpen && app.activeDoc
        ? app.preferences.aiWidth
        : 0
      : app.preferences.sidebarOpen
        ? app.preferences.sidebarWidth
        : 0;
    const room = viewport > 0 ? viewport - other - MAIN_MIN_WIDTH : max;
    return Math.max(min, Math.min(max, room));
  }

  function applyWidth(next: number): void {
    const bounded = Math.round(Math.min(widthLimit(), Math.max(min, next)));
    if (isSidebar) app.setSidebarWidth(bounded);
    else app.setAiWidth(bounded);
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    startX = event.clientX;
    startWidth = current;
    dragging = true;
    document.body.classList.add('panel-resizing');
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a convenience; window-level dragging still works without it.
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (!dragging) return;
    const delta = event.clientX - startX;
    applyWidth(isSidebar ? startWidth + delta : startWidth - delta);
  }

  function stopDrag(event: PointerEvent): void {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('panel-resizing');
    const target = event.currentTarget as HTMLElement;
    if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
  }

  function onLostCapture(): void {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('panel-resizing');
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Home') {
      event.preventDefault();
      reset();
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.shiftKey ? 48 : 16;
    const grow = isSidebar ? event.key === 'ArrowRight' : event.key === 'ArrowLeft';
    applyWidth(current + (grow ? step : -step));
  }

  function reset(): void {
    if (isSidebar) app.resetSidebarWidth();
    else app.resetAiWidth();
  }

  onMount(() => () => document.body.classList.remove('panel-resizing'));
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="panel-resizer {side}"
  class:dragging
  role="separator"
  aria-orientation="vertical"
  aria-label={label}
  aria-valuemin={min}
  aria-valuemax={max}
  aria-valuenow={current}
  tabindex="0"
  title="{label}：拖动调整，双击恢复默认"
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={stopDrag}
  onpointercancel={stopDrag}
  onlostpointercapture={onLostCapture}
  ondblclick={reset}
  onkeydown={onKeyDown}
></div>

<style>
  .panel-resizer {
    position: absolute;
    top: 0;
    height: 100%;
    z-index: 45;
    width: 9px;
    cursor: col-resize;
    touch-action: none;
    outline: none;
    -webkit-tap-highlight-color: transparent;
  }

  .panel-resizer.sidebar {
    left: calc(var(--sidebar-w) - 4px);
  }

  .panel-resizer.assistant {
    right: calc(var(--ai-w) - 4px);
  }

  .panel-resizer::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 3px;
    width: 3px;
    border-radius: 999px;
    background: transparent;
    transition: background-color 0.14s ease;
  }

  .panel-resizer:hover::after,
  .panel-resizer.dragging::after,
  .panel-resizer:focus-visible::after {
    background: var(--border-strong);
  }

  .panel-resizer.dragging::after {
    background: var(--text-faint);
  }

  .panel-resizer:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
    border-radius: 5px;
  }

  :global(body.panel-resizing) {
    cursor: col-resize !important;
    user-select: none !important;
  }

  :global(body.panel-resizing *) {
    cursor: col-resize !important;
  }
</style>
