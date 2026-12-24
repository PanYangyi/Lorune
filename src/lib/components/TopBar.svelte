<script lang="ts">
  import { tick } from 'svelte';
  import { app } from '../state/app.svelte';
  import { kindLabel } from '../utils/paths';
  import { codeLanguageLabelForFileName, prettierParserForFileName } from '../codeLanguages';
  import { editorRegistry } from '../editor/registry';
  import { formatActiveDocument } from '../actions';
  import Icon from './Icon.svelte';
  import BrandMark from './BrandMark.svelte';

  const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

  const activeDoc = $derived(app.activeDoc);
  const hasActive = $derived(Boolean(activeDoc));
  const activeCodeLabel = $derived(
    activeDoc?.kind === 'text' ? codeLanguageLabelForFileName(activeDoc.name) : null,
  );
  const canFormat = $derived(
    Boolean(activeDoc) &&
      (activeDoc?.kind === 'markdown' ||
        activeDoc?.kind === 'json' ||
        (activeDoc?.kind === 'text' && Boolean(prettierParserForFileName(activeDoc.name)))),
  );
  const formatTitle = $derived.by(() => {
    if (!activeDoc) return '整理格式';
    if (activeDoc.kind === 'markdown') return '整理 Markdown 格式';
    if (activeDoc.kind === 'json') return '整理 JSON 格式';
    const label = codeLanguageLabelForFileName(activeDoc.name);
    if (prettierParserForFileName(activeDoc.name)) return `整理 ${label} 格式`;
    return label === '文本' ? '纯文本无需格式化' : `${label} 暂不支持自动格式化`;
  });

  async function activateTab(id: string): Promise<void> {
    app.activateDoc(id);
    await tick();
    editorRegistry.requestMeasure(id);
  }

  async function closeTab(id: string): Promise<void> {
    app.activateDoc(id);
    await app.requestCloseDoc(id);
    await tick();
    if (app.activeId && app.viewMode === 'write') editorRegistry.requestMeasure(app.activeId);
  }

  async function switchView(mode: 'write' | 'read'): Promise<void> {
    if (!activeDoc || activeDoc.kind !== 'markdown') return;
    app.setViewMode(mode);
    await tick();
    if (mode === 'write' && app.activeId) {
      editorRegistry.requestMeasure(app.activeId);
      editorRegistry.focus(app.activeId);
    }
  }

  function toolsTitle(label: string, shortcut?: string): string {
    return shortcut ? `${label}（${shortcut}）` : label;
  }
</script>

<header class="topbar" class:with-sidebar={app.preferences.sidebarOpen} data-tauri-drag-region>
  {#if !app.preferences.sidebarOpen}
    <div class="topbar-leading">
      <button
        class="icon-btn sidebar-toggle"
        type="button"
        title={toolsTitle('展开文件栏', `${mod}B`)}
        aria-label="展开文件栏"
        aria-pressed={app.preferences.sidebarOpen}
        onclick={() => app.toggleSidebar()}
      >
        <Icon name="sidebar" size={16} />
      </button>
      <BrandMark size={26} />
      <span class="brand-name">lorune</span>
    </div>
  {/if}

  <div class="tab-strip" role="tablist" aria-label="打开的文档">
    {#each app.docs as doc (doc.id)}
      <div class="tab" class:active={doc.id === app.activeId}>
        <button
          class="tab-main"
          type="button"
          role="tab"
          aria-selected={doc.id === app.activeId}
          title={doc.relativePath}
          onclick={() => activateTab(doc.id)}
          ondblclick={() => doc.kind === 'markdown' && switchView(app.viewMode === 'write' ? 'read' : 'write')}
        >
          <span class="tab-name">{doc.name}</span>
          {#if doc.conflict}
            <span class="tab-flag danger" title="存在版本冲突" aria-label="存在版本冲突"></span>
          {:else if doc.dirty || doc.saving}
            <span class="tab-flag dirty" title={doc.saving ? '保存中…' : '尚未保存'} aria-label={doc.saving ? '保存中' : '尚未保存'}></span>
          {/if}
        </button>
        <button
          class="tab-close"
          type="button"
          aria-label={`关闭 ${doc.name}`}
          title="关闭标签页"
          onclick={(event) => {
            event.stopPropagation();
            void closeTab(doc.id);
          }}
        >
          <Icon name="x" size={11} />
        </button>
      </div>
    {/each}
    {#if app.workspaces.length > 0}
      <button class="new-tab" type="button" title="新建文本文件" aria-label="新建文本文件" onclick={() => app.openNewFileModal()}>
        <Icon name="plus" size={14} />
      </button>
    {/if}
  </div>

  <div class="actions">
    {#if activeDoc?.kind === 'markdown'}
      <div class="view-switch" role="group" aria-label="视图模式">
        <button
          type="button"
          class:selected={app.viewMode === 'write'}
          aria-pressed={app.viewMode === 'write'}
          title={toolsTitle('写作视图', `${mod}E`)}
          onclick={() => switchView('write')}
        >
          写作
        </button>
        <button
          type="button"
          class:selected={app.viewMode === 'read'}
          aria-pressed={app.viewMode === 'read'}
          title={toolsTitle('阅读视图', `${mod}E`)}
          onclick={() => switchView('read')}
        >
          阅读
        </button>
      </div>
    {:else if activeDoc}
      <span class="kind-pill">
        {activeDoc.kind === 'text' && activeCodeLabel && activeCodeLabel !== '文本'
          ? activeCodeLabel
          : kindLabel(activeDoc.kind)}
      </span>
    {/if}

    <button
      class="tool-btn"
      type="button"
      title={toolsTitle(formatTitle, 'Alt ⇧ F')}
      aria-label="格式化当前文档"
      disabled={!hasActive || !canFormat}
      onclick={() => void formatActiveDocument()}
    >
      <span class="format-glyph" aria-hidden="true">≡</span>
      <span class="tool-label">整理</span>
    </button>

    <button
      class="tool-btn ai-toggle"
      class:active={app.preferences.aiOpen}
      type="button"
      title={toolsTitle('AI 助手', `${mod}J`)}
      aria-label="切换 AI 助手"
      aria-pressed={app.preferences.aiOpen}
      onclick={() => app.toggleAiPanel()}
    >
      <Icon name="sparkles" size={15} />
      <span class="tool-label">助手</span>
    </button>

    <button
      class="icon-btn"
      type="button"
      title={toolsTitle(app.focusMode ? '退出专注模式' : '进入专注模式', 'Esc 退出')}
      aria-label={app.focusMode ? '退出专注模式' : '进入专注模式'}
      disabled={!hasActive}
      onclick={() => app.toggleFocus()}
    >
      <Icon name={app.focusMode ? 'minimize-2' : 'maximize-2'} size={15} />
    </button>

    <button
      class="icon-btn"
      type="button"
      title={toolsTitle('设置', `${mod},`)}
      aria-label="打开设置"
      onclick={() => app.openSettings('general')}
    >
      <Icon name="sliders" size={15} />
    </button>
  </div>
</header>

<style>
  .topbar {
    position: relative;
    z-index: 30;
    display: flex;
    align-items: center;
    height: var(--topbar-h);
    flex: none;
    padding-left: 10px;
    padding-right: 10px;
    gap: 8px;
    border-bottom: 1px solid var(--border);
    background: var(--bg);
    user-select: none;
  }

  .topbar:not(.with-sidebar) {
    padding-left: var(--titlebar-safe-inline, 10px);
  }

  .topbar-leading {
    display: flex;
    align-items: center;
    flex: none;
    gap: 6px;
  }

  .sidebar-toggle {
    width: 29px;
    height: 29px;
  }

  .brand-name {
    color: var(--text-strong);
    font-size: 15px;
    font-weight: 650;
    letter-spacing: 0.025em;
    white-space: nowrap;
  }

  .tab-strip {
    display: flex;
    align-items: center;
    align-self: stretch;
    flex: 1;
    min-width: 0;
    gap: 6px;
    padding: 0 4px 0 2px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }

  .tab-strip::-webkit-scrollbar {
    display: none;
  }

  .tab {
    display: flex;
    align-items: center;
    flex: 0 1 172px;
    min-width: 78px;
    max-width: 212px;
    height: 31px;
    border-radius: 999px;
    background: var(--surface-hover);
    color: var(--text-muted);
    font-weight: 500;
    transition:
      color 0.12s ease,
      background-color 0.12s ease;
  }

  .tab:hover {
    background: var(--border);
    color: var(--text-strong);
  }

  .tab.active {
    background: var(--accent);
    color: var(--accent-contrast);
    font-weight: 600;
  }

  .tab.active:hover {
    background: var(--accent);
    color: var(--accent-contrast);
  }

  .tab-main {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 2px 0 13px;
    color: inherit;
    font-size: 12px;
    text-align: left;
  }

  .tab-main:focus-visible {
    outline-offset: -3px;
    border-radius: 999px;
  }

  .tab.active .tab-main:focus-visible {
    outline-color: var(--accent-contrast);
  }

  .tab-name {
    overflow: hidden;
    flex: 1;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-flag {
    width: 5px;
    height: 5px;
    flex: none;
    border-radius: 50%;
  }

  .tab-flag.dirty {
    background: var(--text-muted);
  }

  .tab-flag.danger {
    background: var(--danger);
  }

  .tab.active .tab-flag.dirty {
    background: color-mix(in srgb, var(--accent-contrast) 68%, transparent);
  }

  .tab-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    margin: 0 4px 0 0;
    flex: none;
    border-radius: 50%;
    color: inherit;
    opacity: 0;
    transition:
      opacity 0.12s ease,
      background-color 0.12s ease,
      color 0.12s ease;
  }

  .tab:hover .tab-close,
  .tab.active .tab-close,
  .tab-close:focus-visible {
    opacity: 0.72;
  }

  .tab-close:hover {
    background: color-mix(in srgb, var(--text) 12%, transparent);
    color: var(--text-strong);
    opacity: 1;
  }

  .tab.active .tab-close:hover {
    background: color-mix(in srgb, var(--accent-contrast) 22%, transparent);
    color: var(--accent-contrast);
  }

  .new-tab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    margin: 0 0 0 2px;
    flex: none;
    border-radius: 50%;
    color: var(--text-faint);
    transition:
      background-color 0.12s ease,
      color 0.12s ease;
  }

  .new-tab:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .actions {
    display: flex;
    align-items: center;
    flex: none;
    gap: 1px;
    margin-left: auto;
  }

  .view-switch {
    display: inline-flex;
    align-items: center;
    height: 27px;
    margin-right: 4px;
    padding: 1px;
    border-radius: 5px;
    background: var(--surface-hover);
  }

  .view-switch button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 25px;
    padding: 0 8px;
    border-radius: 4px;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 500;
    white-space: nowrap;
    transition:
      background-color 0.12s ease,
      color 0.12s ease;
  }

  .view-switch button:hover {
    color: var(--text-strong);
  }

  .view-switch button.selected {
    background: var(--bg);
    color: var(--text-strong);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.07);
  }

  .kind-pill {
    display: inline-flex;
    align-items: center;
    height: 22px;
    margin-right: 5px;
    padding: 0 7px;
    border-radius: 3px;
    background: var(--surface-hover);
    color: var(--text-muted);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.05em;
  }

  .tool-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 7px;
    border-radius: 5px;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 500;
    white-space: nowrap;
    transition:
      background-color 0.12s ease,
      color 0.12s ease;
  }

  .tool-btn:hover:not(:disabled) {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .tool-btn.ai-toggle {
    color: var(--text-muted);
  }

  .tool-btn.ai-toggle:hover:not(:disabled),
  .tool-btn.ai-toggle.active {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .format-glyph {
    display: inline-block;
    height: 15px;
    font-family: Georgia, serif;
    font-size: 16px;
    font-weight: 700;
    line-height: 14px;
  }

  @media (max-width: 1190px) {
    .tool-btn .tool-label {
      display: none;
    }

    .tool-btn {
      padding: 0 6px;
    }

    .tab {
      flex-basis: 142px;
    }
  }
</style>
