<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { app } from './lib/state/app.svelte';
  import TopBar from './lib/components/TopBar.svelte';
  import Sidebar from './lib/components/Sidebar.svelte';
  import Welcome from './lib/components/Welcome.svelte';
  import StatusBar from './lib/components/StatusBar.svelte';
  import NewFileModal from './lib/components/NewFileModal.svelte';
  import ConflictDialog from './lib/components/ConflictDialog.svelte';
  import Toasts from './lib/components/Toasts.svelte';
  import Icon from './lib/components/Icon.svelte';
  import BrandMark from './lib/components/BrandMark.svelte';
  import PanelResizer from './lib/components/PanelResizer.svelte';
  import {
    errorMessage,
    getStartupFile,
    isTauriRuntime,
    listenOpenFile,
    listenWorkspaceChanges,
  } from './lib/api';
  import { editorRegistry } from './lib/editor/registry';
  import { formatActiveDocument, openSafeExternalLink } from './lib/actions';
  import {
    applyAppearance,
    fitPanelWidths,
    forgetLastDocument,
    readLastDocument,
    readWorkspacePaths,
    rememberLastDocument,
    systemPrefersDark,
  } from './lib/preferences';
  import type { FileNode } from './lib/types';

  type EditorPaneComponent = typeof import('./lib/components/EditorPane.svelte')['default'];
  type MarkdownViewComponent = typeof import('./lib/components/MarkdownView.svelte')['default'];
  type AiPanelComponent = typeof import('./lib/components/AiPanel.svelte')['default'];
  type SettingsModalComponent = typeof import('./lib/components/SettingsModal.svelte')['default'];

  // The editor is the heavy part of the first paint. Everything below is loaded
  // only when the first document (or the specific panel) is actually requested.
  let EditorPane = $state<EditorPaneComponent | null>(null);
  let MarkdownView = $state<MarkdownViewComponent | null>(null);
  let AiPanel = $state<AiPanelComponent | null>(null);
  let SettingsModal = $state<SettingsModalComponent | null>(null);

  let editorLoadStarted = false;
  let markdownLoadStarted = false;
  let aiLoadStarted = false;
  let settingsLoadStarted = false;

  let editorError = $state<string | null>(null);
  let markdownError = $state<string | null>(null);
  let aiError = $state<string | null>(null);

  let systemDark = $state(systemPrefersDark());
  let booted = $state(readWorkspacePaths().length === 0);
  let viewportWidth = $state(0);
  let closeInProgress = false;

  const activeDoc = $derived(app.activeDoc);
  const readingActive = $derived(
    Boolean(activeDoc && activeDoc.kind === 'markdown' && app.viewMode === 'read'),
  );
  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  let appliedWindowTheme: 'light' | 'dark' | null = null;
  let windowThemeRequest = 0;

  // The in-page chrome is already themed by CSS. Keep the native title bar in
  // step with the resolved appearance so a light paper page never sits under a
  // dark system title bar (and vice versa in the dark theme).
  async function syncNativeTitleBar(theme: 'light' | 'dark'): Promise<void> {
    if (!isTauriRuntime() || appliedWindowTheme === theme) return;
    appliedWindowTheme = theme;
    const request = ++windowThemeRequest;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      if (request !== windowThemeRequest) return;
      await getCurrentWindow().setTheme(theme);
    } catch (error) {
      if (request === windowThemeRequest) appliedWindowTheme = null;
      console.warn('无法同步标题栏主题：', errorMessage(error));
    }
  }

  async function loadEditorPane(): Promise<void> {
    if (editorLoadStarted) return;
    editorLoadStarted = true;
    try {
      const module = await import('./lib/components/EditorPane.svelte');
      EditorPane = module.default;
      await tick();
      const current = app.activeDoc;
      if (current && app.viewMode === 'write') {
        editorRegistry.requestMeasure(current.id);
        editorRegistry.focus(current.id);
      }
    } catch (error) {
      editorError = errorMessage(error);
    }
  }

  async function loadMarkdownView(): Promise<void> {
    if (markdownLoadStarted) return;
    markdownLoadStarted = true;
    try {
      const module = await import('./lib/components/MarkdownView.svelte');
      MarkdownView = module.default;
    } catch (error) {
      markdownError = errorMessage(error);
    }
  }

  async function loadAiPanel(): Promise<void> {
    if (aiLoadStarted) return;
    aiLoadStarted = true;
    try {
      const module = await import('./lib/components/AiPanel.svelte');
      AiPanel = module.default;
    } catch (error) {
      aiError = errorMessage(error);
    }
  }

  async function loadSettingsModal(): Promise<void> {
    if (settingsLoadStarted) return;
    settingsLoadStarted = true;
    try {
      const module = await import('./lib/components/SettingsModal.svelte');
      SettingsModal = module.default;
    } catch (error) {
      app.toast('error', `设置面板载入失败：${errorMessage(error)}`);
    }
  }

  function findNode(entries: FileNode[], relativePath: string): FileNode | null {
    for (const node of entries) {
      if (node.relativePath === relativePath) return node;
      if (node.isDir) {
        const nested = findNode(node.children, relativePath);
        if (nested) return nested;
      }
    }
    return null;
  }

  async function restoreSession(): Promise<void> {
    const lastDocument = readLastDocument();
    try {
      await app.openLastWorkspace();
      const workspace = lastDocument
        ? app.workspaces.find((item) => item.root === lastDocument.root)
        : null;
      if (workspace && lastDocument) {
        const node = findNode(workspace.entries, lastDocument.relativePath);
        if (node && !node.isDir) await app.openFile(node);
      }
    } catch (error) {
      app.toast('error', `恢复上次工作区失败：${errorMessage(error)}`);
    } finally {
      booted = true;
    }
  }

  async function toggleReadingMode(): Promise<void> {
    const doc = app.activeDoc;
    if (!doc || doc.kind !== 'markdown') return;
    if (app.viewMode === 'write') {
      app.setViewMode('read');
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      return;
    }
    app.setViewMode('write');
    await tick();
    editorRegistry.requestMeasure(doc.id);
    editorRegistry.focus(doc.id);
  }

  async function switchToWriteFromReading(): Promise<void> {
    const doc = app.activeDoc;
    if (!doc) return;
    app.setViewMode('write');
    await tick();
    editorRegistry.requestMeasure(doc.id);
    editorRegistry.focus(doc.id);
  }

  async function exitFocusMode(): Promise<void> {
    app.focusMode = false;
    await tick();
    const doc = app.activeDoc;
    if (doc && app.viewMode === 'write') {
      editorRegistry.requestMeasure(doc.id);
      editorRegistry.focus(doc.id);
    }
  }

  async function enterFocusMode(): Promise<void> {
    if (app.focusMode) return;
    if (!app.activeDoc) {
      app.toast('info', '先打开一篇文档，再进入专注模式。');
      return;
    }
    app.toggleFocus();
  }

  async function toggleSidebar(): Promise<void> {
    app.toggleSidebar();
    await tick();
    if (app.activeDoc && app.viewMode === 'write') editorRegistry.requestMeasure(app.activeDoc.id);
  }

  async function toggleAi(): Promise<void> {
    if (!app.activeDoc) {
      app.toast('info', '先打开一篇文档，再请出写作助手。');
      return;
    }
    app.toggleAiPanel();
    await tick();
    if (app.activeDoc && app.viewMode === 'write') editorRegistry.requestMeasure(app.activeDoc.id);
  }

  function isPlainTextControl(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return false;
    return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
  }

  function onGlobalKeyDown(event: KeyboardEvent): void {
    if (event.isComposing || !booted) return;
    // The Markdown lightbox is a modal top-layer dialog; its own handler owns
    // Escape, zoom shortcuts and arrow-key panning while it is open.
    if ((event.target as Element | null)?.closest?.('dialog.image-lightbox')) return;

    if (event.key === 'Escape') {
      if (app.settingsOpen) return; // SettingsModal handles its own Escape.
      if (app.newFileOpen) {
        event.preventDefault();
        event.stopPropagation();
        app.closeNewFileModal();
        return;
      }
      if (app.conflictDocId) {
        event.preventDefault();
        event.stopPropagation();
        app.dismissConflict();
        return;
      }
      if (app.focusMode) {
        event.preventDefault();
        event.stopPropagation();
        void exitFocusMode();
      }
      return;
    }

    if (app.settingsOpen || app.newFileOpen || app.conflictDocId) return;

    const primary = isMac ? event.metaKey : event.ctrlKey;
    const key = event.key.toLowerCase();

    // Formatting uses the Option/Alt + Shift + F convention from settings.
    // event.code stays stable when Option changes event.key on macOS.
    if (!primary && event.altKey && event.shiftKey && event.code === 'KeyF') {
      event.preventDefault();
      event.stopPropagation();
      void formatActiveDocument();
      return;
    }

    if (!primary || event.altKey) return;

    // Inside native text controls, leave editing keys alone. Saving is the one
    // global action that safely applies everywhere.
    if (isPlainTextControl(event.target)) {
      if (key === 's' && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        void app.saveActive(true);
      }
      return;
    }

    const plainWithCommand = !event.shiftKey;
    if (plainWithCommand && key === 's') {
      event.preventDefault();
      event.stopPropagation();
      void app.saveActive(true);
    } else if (plainWithCommand && key === 'n') {
      event.preventDefault();
      event.stopPropagation();
      if (app.workspaces.length > 0) app.openNewFileModal('markdown');
    } else if (plainWithCommand && key === 'e') {
      event.preventDefault();
      event.stopPropagation();
      void toggleReadingMode();
    } else if (plainWithCommand && (key === 'b' || event.key === '\\')) {
      event.preventDefault();
      event.stopPropagation();
      void toggleSidebar();
    } else if (plainWithCommand && key === 'j') {
      event.preventDefault();
      event.stopPropagation();
      void toggleAi();
    } else if (!event.shiftKey && key === ',') {
      event.preventDefault();
      event.stopPropagation();
      app.openSettings();
    } else if (event.shiftKey && key === 'f') {
      event.preventDefault();
      event.stopPropagation();
      if (app.focusMode) void exitFocusMode();
      else void enterFocusMode();
    }
  }

  onMount(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    systemDark = media.matches;
    const onMediaChange = (event: MediaQueryListEvent): void => {
      systemDark = event.matches;
    };
    media.addEventListener?.('change', onMediaChange);

    const onViewportResize = (): void => {
      viewportWidth = window.innerWidth;
    };
    viewportWidth = window.innerWidth;
    window.addEventListener('resize', onViewportResize);

    window.addEventListener('keydown', onGlobalKeyDown, true);

    // A file association launch passes a file as argv[1]. Wait for the saved
    // session first, then open that file on top of it as a normal read tab.
    void (async () => {
      if (!booted) await restoreSession();
      try {
        const startupFile = await getStartupFile();
        if (startupFile) await app.openPathFromOs(startupFile);
      } catch (error) {
        console.warn('无法打开启动文件：', errorMessage(error));
      }
    })();

    const onWindowFocus = (): void => {
      if (app.activeDoc) void app.checkExternalActive();
    };
    window.addEventListener('focus', onWindowFocus);

    // The Rust watcher pushes changes immediately. This slow poll is only a
    // fallback for platforms where the OS watcher could not be registered.
    const pollTimer = window.setInterval(() => {
      if (!document.hidden && app.activeDoc && !app.conflictDocId) void app.checkExternalActive();
    }, 15000);

    let unlistenClose: (() => void) | null = null;
    let unlistenWorkspace: (() => void) | null = null;
    let unlistenOpenFile: (() => void) | null = null;
    if (isTauriRuntime()) {
      void listenWorkspaceChanges(() => app.scheduleRefresh())
        .then((unlisten) => {
          unlistenWorkspace = unlisten;
        })
        .catch((error) => {
          console.warn('无法启动文件夹监听：', errorMessage(error));
        });

      // A second launch (for example clicking a .md file while lorune is
      // already running) is forwarded here by the single-instance plugin.
      void listenOpenFile((path) => {
        void app.openPathFromOs(path);
      })
        .then((unlisten) => {
          unlistenOpenFile = unlisten;
        })
        .catch((error) => {
          console.warn('无法监听外部打开请求：', errorMessage(error));
        });

      void (async () => {
        try {
          const { getCurrentWindow } = await import('@tauri-apps/api/window');
          const currentWindow = getCurrentWindow();
          unlistenClose = await currentWindow.onCloseRequested(async (event) => {
            if (!app.hasUnsavedWork) return;
            event.preventDefault();
            if (closeInProgress) return;
            closeInProgress = true;
            try {
              const saved = await app.ensureAllSaved();
              if (saved) {
                await currentWindow.destroy();
                return;
              }
              const conflicted = app.docs.find((item) => item.conflict);
              if (conflicted) app.openConflict(conflicted.id);
              app.toast('error', '还有未保存的内容或版本冲突，请先处理后再关闭窗口。');
            } finally {
              closeInProgress = false;
            }
          });
        } catch (error) {
          console.warn('无法注册关闭保护：', errorMessage(error));
        }
      })();
    }

    return () => {
      media.removeEventListener?.('change', onMediaChange);
      window.removeEventListener('resize', onViewportResize);
      window.removeEventListener('keydown', onGlobalKeyDown, true);
      window.removeEventListener('focus', onWindowFocus);
      window.clearInterval(pollTimer);
      unlistenClose?.();
      unlistenWorkspace?.();
      unlistenOpenFile?.();
    };
  });

  $effect(() => {
    // Lazy entry points: these make the initial bundle small without changing
    // the always-ready feel once a document is open.
    if (app.docs.length > 0 && !EditorPane) void loadEditorPane();
    if (readingActive && !MarkdownView) void loadMarkdownView();
    if (app.preferences.aiOpen && activeDoc && !AiPanel) void loadAiPanel();
    if (app.settingsOpen && !SettingsModal) void loadSettingsModal();
  });

  $effect(() => {
    const resolved = applyAppearance(app.preferences, systemDark);
    void syncNativeTitleBar(resolved);
    const doc = app.activeDoc;
    document.title = doc ? `${doc.dirty ? '• ' : ''}${doc.name} — lorune` : 'lorune';
  });

  $effect(() => {
    if (viewportWidth <= 0) return;
    const next = fitPanelWidths(
      app.preferences.sidebarWidth,
      app.preferences.aiWidth,
      viewportWidth,
      app.preferences.sidebarOpen && !app.focusMode,
      app.preferences.aiOpen && Boolean(activeDoc) && !app.focusMode,
    );
    if (
      next.sidebarWidth !== app.preferences.sidebarWidth ||
      next.aiWidth !== app.preferences.aiWidth
    ) {
      app.updatePreferences(next);
    }
  });

  $effect(() => {
    const doc = app.activeDoc;
    if (!booted || app.workspaces.length === 0) return;
    if (doc) rememberLastDocument({ root: doc.root, relativePath: doc.relativePath });
    else forgetLastDocument();
  });

  $effect(() => {
    // The sidebar, assistant panel, and focus mode all change the editor width.
    // Ask CodeMirror to re-measure once Svelte has settled the new layout.
    void app.preferences.sidebarOpen;
    void app.preferences.aiOpen;
    void app.preferences.sidebarWidth;
    void app.preferences.aiWidth;
    void app.focusMode;
    void app.viewMode;
    void app.activeId;
    void tick().then(() => {
      if (app.activeId) editorRegistry.requestMeasure(app.activeId);
    });
  });
</script>

<div class="app-shell" class:focus-mode={app.focusMode} class:mac={isMac}>
  {#if app.focusMode && activeDoc}
    <header class="focus-bar" data-tauri-drag-region>
      <div class="focus-identity" data-tauri-drag-region>
        <span class="focus-name">{activeDoc.name}</span>
        {#if activeDoc.dirty}
          <span class="focus-dirty" title="尚未保存" aria-label="尚未保存"></span>
        {/if}
      </div>
      <button class="focus-exit" type="button" onclick={() => void exitFocusMode()} title="退出专注模式">
        <Icon name="minimize-2" size={14} />
        <span>退出专注</span>
        <span class="focus-kbd">Esc</span>
      </button>
    </header>
  {/if}

  <div class="app-body">
    {#if !app.focusMode && app.preferences.sidebarOpen}
      <Sidebar />
      <PanelResizer side="sidebar" />
    {/if}

    <div class="main-column">
      {#if !(app.focusMode && activeDoc)}
        <TopBar />
      {/if}

      <div class="work-area">
        <main class="document-area">
          {#if activeDoc}
            <div class="document-stage">
              {#each app.docs as doc (doc.id)}
                <div class="editor-slot" class:active={doc.id === activeDoc.id && !readingActive}>
                  {#if EditorPane}
                    <EditorPane {doc} />
                  {:else if doc.id === activeDoc.id && !readingActive}
                    <div class="stage-message">
                      {#if editorError}
                        <Icon name="alert-triangle" size={22} />
                        <p>编辑器载入失败</p>
                        <span>{editorError}</span>
                      {:else}
                        <span class="spinner" aria-hidden="true"></span>
                        <p>正在载入编辑器…</p>
                      {/if}
                    </div>
                  {/if}
                </div>
              {/each}

              {#if readingActive}
                <div class="reading-slot">
                  {#if MarkdownView}
                    <MarkdownView
                      doc={activeDoc}
                      onOpenLink={(href: string) => void openSafeExternalLink(href)}
                      onEdit={() => void switchToWriteFromReading()}
                    />
                  {:else if markdownError}
                    <div class="stage-message">
                      <Icon name="alert-triangle" size={22} />
                      <p>阅读视图载入失败</p>
                      <span>{markdownError}</span>
                    </div>
                  {:else}
                    <div class="stage-message">
                      <span class="spinner" aria-hidden="true"></span>
                      <p>正在载入阅读视图…</p>
                    </div>
                  {/if}
                </div>
              {/if}
            </div>

            {#if !app.focusMode}
              <StatusBar />
            {/if}
          {:else}
            <div class="welcome-host">
              <Welcome />
            </div>
          {/if}
        </main>

        {#if !app.focusMode && app.preferences.aiOpen && activeDoc}
          {#if AiPanel}
            <AiPanel />
          {:else}
            <aside class="ai-placeholder" aria-label="写作助手载入中">
              {#if aiError}
                <Icon name="alert-triangle" size={20} />
                <p>助手面板载入失败</p>
                <span>{aiError}</span>
              {:else}
                <span class="spinner" aria-hidden="true"></span>
                <p>正在载入 AI 助手…</p>
              {/if}
            </aside>
          {/if}
          <PanelResizer side="assistant" />
        {/if}
      </div>
    </div>
  </div>

  {#if !booted}
    <div class="boot-screen" data-tauri-drag-region role="status" aria-live="polite">
      <div class="boot-inner" data-tauri-drag-region>
        <div class="boot-mark" data-tauri-drag-region>
          <BrandMark size={32} />
          <span>lorune</span>
        </div>
        <p class="boot-status"><span class="spinner" aria-hidden="true"></span> 正在载入工作区…</p>
      </div>
    </div>
  {/if}

  {#if app.newFileOpen}
    <NewFileModal />
  {/if}
  <ConflictDialog />
  {#if app.settingsOpen && SettingsModal}
    <SettingsModal />
  {/if}
  <Toasts />
</div>

<style>
  .app-shell {
    position: relative;
    isolation: isolate;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    overflow: hidden;
    background: var(--bg);
    color: var(--text);
    --titlebar-safe-inline: 10px;
    --titlebar-safe-top: 0px;
  }

  .app-shell.mac {
    --titlebar-safe-inline: 84px;
    --titlebar-safe-top: 28px;
  }

  .app-body {
    position: relative;
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .main-column {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .work-area {
    position: relative;
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .document-area {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--bg);
  }

  .document-stage {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--bg);
  }

  .editor-slot {
    position: absolute;
    inset: 0;
    min-width: 0;
    visibility: hidden;
    opacity: 0;
    pointer-events: none;
  }

  .editor-slot.active {
    visibility: visible;
    opacity: 1;
    pointer-events: auto;
  }

  .reading-slot {
    position: absolute;
    inset: 0;
    z-index: 4;
    overflow: hidden;
    background: var(--bg);
    animation: fade-in 0.14s ease;
  }

  .welcome-host {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .stage-message {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 11px;
    height: 100%;
    padding: 30px;
    color: var(--text-muted);
    text-align: center;
    background: var(--bg);
  }

  .stage-message p {
    margin: 0;
    color: var(--text);
    font-size: 14px;
    font-weight: 550;
  }

  .stage-message > span:last-child:not(.spinner) {
    max-width: 420px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--text-muted);
  }

  .spinner {
    display: inline-block;
    width: 17px;
    height: 17px;
    border: 2px solid color-mix(in srgb, var(--text-muted) 30%, transparent);
    border-top-color: var(--accent);
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
  }

  .ai-placeholder {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    width: var(--ai-w);
    height: 100%;
    padding: 24px;
    border-left: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted);
    text-align: center;
  }

  .ai-placeholder p {
    margin: 0;
    color: var(--text);
    font-size: 13px;
    font-weight: 550;
  }

  .ai-placeholder > span:last-child:not(.spinner) {
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--text-muted);
  }

  .focus-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    height: 44px;
    padding: 0 14px 0 var(--titlebar-safe-inline, 84px);
    gap: 18px;
    border-bottom: 1px solid var(--border);
    background: var(--bg-elev);
    user-select: none;
    animation: fade-in 0.16s ease;
  }

  .focus-identity {
    display: flex;
    align-items: center;
    min-width: 0;
    gap: 9px;
  }

  .focus-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
    font-size: 12.5px;
    font-weight: 550;
  }

  .focus-dirty {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: 50%;
    background: var(--text-muted);
  }

  .focus-exit {
    display: inline-flex;
    align-items: center;
    flex: none;
    gap: 6px;
    height: 28px;
    padding: 0 8px 0 9px;
    border-radius: 7px;
    color: var(--text-muted);
    font-size: 11.5px;
    white-space: nowrap;
    transition:
      background-color 0.15s ease,
      color 0.15s ease;
  }

  .focus-exit:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .focus-kbd {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 5px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    color: var(--text-faint);
    font-size: 9.5px;
    line-height: 1;
  }

  .boot-screen {
    position: absolute;
    inset: 0;
    z-index: 200;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg);
  }

  .boot-inner {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    padding: 34px 44px;
    text-align: center;
  }

  .boot-mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 9px;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: 22px;
    font-weight: 600;
    letter-spacing: 0.02em;
    line-height: 1.2;
  }

  .boot-status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    color: var(--text-muted);
    font-size: 11.5px;
    letter-spacing: 0.03em;
  }

  .boot-status .spinner {
    width: 11px;
    height: 11px;
    border-width: 1.5px;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }
</style>
