<script lang="ts">
  import { tick } from 'svelte';
  import { app } from '../state/app.svelte';
  import { kindLabel } from '../utils/paths';
  import { editorRegistry } from '../editor/registry';
  import { formatActiveDocument } from '../actions';
  import Icon from './Icon.svelte';

  const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

  const activeDoc = $derived(app.activeDoc);
  const hasActive = $derived(Boolean(activeDoc));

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

<header class="topbar" data-tauri-drag-region>
  <div class="brand-zone">
    <button
      class="icon-btn sidebar-toggle"
      type="button"
      title={toolsTitle(app.preferences.sidebarOpen ? '收起文件栏' : '展开文件栏', `${mod}B`)}
      aria-label={app.preferences.sidebarOpen ? '收起文件栏' : '展开文件栏'}
      aria-pressed={app.preferences.sidebarOpen}
      onclick={() => app.toggleSidebar()}
    >
      <Icon name="sidebar" size={17} />
    </button>
    <div class="brand" aria-label="简墨">
      <span class="brand-mark">简</span>
      <span class="brand-name">简墨</span>
    </div>
  </div>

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
          <span class="tab-icon" class:json={doc.kind === 'json'} class:plain={doc.kind === 'text'}>
            <Icon name={doc.kind === 'json' ? 'braces' : doc.kind === 'markdown' ? 'file-text' : 'file'} size={13} />
          </span>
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
          <Icon name="x" size={12} />
        </button>
      </div>
    {/each}
    {#if app.workspace}
      <button class="new-tab" type="button" title="新建文本文件" aria-label="新建文本文件" onclick={() => app.openNewFileModal()}>
        <Icon name="plus" size={15} />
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
          <Icon name="pen-line" size={14} />
          <span class="tool-label">写作</span>
        </button>
        <button
          type="button"
          class:selected={app.viewMode === 'read'}
          aria-pressed={app.viewMode === 'read'}
          title={toolsTitle('阅读视图', `${mod}E`)}
          onclick={() => switchView('read')}
        >
          <Icon name="book-open" size={14} />
          <span class="tool-label">阅读</span>
        </button>
      </div>
    {:else if activeDoc}
      <span class="kind-pill">{kindLabel(activeDoc.kind)}</span>
    {/if}

    <button
      class="tool-btn"
      type="button"
      title={toolsTitle(activeDoc?.kind === 'markdown' ? '整理 Markdown 格式' : '整理 JSON 格式', 'Alt ⇧ F')}
      aria-label="格式化当前文档"
      disabled={!hasActive || activeDoc?.kind === 'text'}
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
      <Icon name={app.focusMode ? 'minimize-2' : 'maximize-2'} size={16} />
    </button>

    <button
      class="icon-btn"
      type="button"
      title={toolsTitle('设置', `${mod},`)}
      aria-label="打开设置"
      onclick={() => app.openSettings('general')}
    >
      <Icon name="sliders" size={16} />
    </button>
  </div>
</header>

<style>
  .topbar {
    position: relative;
    z-index: 30;
    display: flex;
    align-items: center;
    height: 50px;
    flex: none;
    padding-left: 84px;
    padding-right: 12px;
    gap: 10px;
    border-bottom: 1px solid var(--border);
    background: color-mix(in srgb, var(--bg-elev) 96%, transparent);
    box-shadow: 0 1px 0 color-mix(in srgb, var(--bg-elev) 65%, transparent);
    user-select: none;
  }

  .brand-zone {
    display: flex;
    align-items: center;
    flex: none;
    gap: 5px;
    min-width: 151px;
  }

  .sidebar-toggle {
    width: 29px;
    height: 29px;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: 2px;
    padding-right: 12px;
    white-space: nowrap;
  }

  .brand-mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 23px;
    height: 23px;
    border-radius: 6px;
    background: var(--accent);
    color: var(--accent-contrast);
    font-family: var(--font-serif);
    font-size: 14px;
    font-weight: 700;
    line-height: 1;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14);
  }

  .brand-name {
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 17px;
    font-weight: 700;
    letter-spacing: 0.11em;
  }

  .tab-strip {
    display: flex;
    align-items: flex-end;
    align-self: stretch;
    flex: 1;
    min-width: 0;
    gap: 2px;
    padding-top: 10px;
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
    flex: 0 1 176px;
    min-width: 72px;
    max-width: 210px;
    height: 35px;
    border-radius: 9px 9px 0 0;
    color: var(--text-muted);
    transition:
      color 0.15s ease,
      background-color 0.15s ease;
  }

  .tab:hover {
    background: color-mix(in srgb, var(--surface-hover) 65%, transparent);
    color: var(--text);
  }

  .tab.active {
    position: relative;
    background: var(--bg);
    color: var(--text-strong);
    box-shadow:
      0 0 0 1px var(--border),
      0 3px 0 var(--bg);
  }

  .tab.active::after {
    content: '';
    position: absolute;
    right: 12px;
    bottom: -1px;
    left: 12px;
    height: 2px;
    border-radius: 2px 2px 0 0;
    background: var(--accent);
  }

  .tab-main {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0 2px 0 10px;
    color: inherit;
    font-size: 12px;
    text-align: left;
  }

  .tab-icon {
    color: var(--accent);
    opacity: 0.9;
  }

  .tab-icon.json {
    color: var(--warning);
  }

  .tab-icon.plain {
    color: var(--text-muted);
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
    background: var(--warning);
  }

  .tab-flag.danger {
    background: var(--danger);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--danger) 20%, transparent);
  }

  .tab-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    margin: 0 4px 0 0;
    flex: none;
    border-radius: 5px;
    color: var(--text-faint);
    opacity: 0;
    transition:
      opacity 0.14s ease,
      background-color 0.14s ease,
      color 0.14s ease;
  }

  .tab:hover .tab-close,
  .tab.active .tab-close,
  .tab-close:focus-visible {
    opacity: 1;
  }

  .tab-close:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .new-tab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 27px;
    height: 27px;
    margin: 0 0 5px 3px;
    flex: none;
    border-radius: 7px;
    color: var(--text-faint);
    transition:
      background-color 0.15s ease,
      color 0.15s ease;
  }

  .new-tab:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .actions {
    display: flex;
    align-items: center;
    flex: none;
    gap: 2px;
    margin-left: auto;
  }

  .view-switch {
    display: inline-flex;
    align-items: center;
    height: 29px;
    margin-right: 4px;
    padding: 2px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
  }

  .view-switch button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 23px;
    padding: 0 9px;
    border-radius: 6px;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 550;
    white-space: nowrap;
    transition:
      background-color 0.15s ease,
      color 0.15s ease;
  }

  .view-switch button:hover {
    color: var(--text-strong);
  }

  .view-switch button.selected {
    background: var(--bg-elev);
    color: var(--accent-strong);
    box-shadow: var(--shadow-soft);
  }

  .kind-pill {
    display: inline-flex;
    align-items: center;
    height: 25px;
    margin-right: 5px;
    padding: 0 8px;
    border-radius: 6px;
    background: var(--surface);
    color: var(--text-muted);
    font-size: 10px;
    font-weight: 650;
    letter-spacing: 0.05em;
  }

  .tool-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 29px;
    padding: 0 8px;
    border-radius: 7px;
    color: var(--text-muted);
    font-size: 11.5px;
    font-weight: 550;
    white-space: nowrap;
    transition:
      background-color 0.15s ease,
      color 0.15s ease;
  }

  .tool-btn:hover:not(:disabled) {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .tool-btn.ai-toggle {
    color: var(--accent-strong);
  }

  .tool-btn.ai-toggle:hover:not(:disabled),
  .tool-btn.ai-toggle.active {
    background: var(--accent-soft);
  }

  .format-glyph {
    display: inline-block;
    height: 16px;
    font-family: Georgia, serif;
    font-size: 17px;
    font-weight: 700;
    line-height: 15px;
  }

  @media (max-width: 1190px) {
    .tool-btn .tool-label {
      display: none;
    }

    .tool-btn {
      padding: 0 7px;
    }

    .brand-zone {
      min-width: 127px;
    }

    .tab {
      flex-basis: 146px;
    }
  }

  @media (max-width: 980px) {
    .view-switch button:not(.selected) .tool-label {
      display: none;
    }

    .view-switch button {
      padding: 0 6px;
    }

    .brand-name {
      display: none;
    }

    .brand-zone {
      min-width: 79px;
    }
  }
</style>
