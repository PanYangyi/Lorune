<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../state/app.svelte';
  import { chooseAndAddFolders } from '../actions';
  import { readWorkspacePaths } from '../preferences';
  import Icon from './Icon.svelte';

  let recentFolders = $state(0);
  let startingUp = $state(false);

  onMount(() => {
    recentFolders = readWorkspacePaths().length;
  });

  const totalFiles = $derived(app.workspaces.reduce((sum, workspace) => sum + workspace.fileCount, 0));

  async function openRecent(): Promise<void> {
    if (startingUp || recentFolders === 0) return;
    startingUp = true;
    try {
      await app.openLastWorkspace();
    } finally {
      startingUp = false;
    }
  }

  function openCreate(kind: 'markdown' | 'json' | 'text'): void {
    app.openNewFileModal(kind);
  }
</script>

<div class="welcome">
  <div class="welcome-inner">
    {#if app.workspaces.length === 0}
      <section class="panel empty-panel" aria-labelledby="welcome-title">
        <p class="eyebrow">本地工作区</p>
        <h1 id="welcome-title">开始写作</h1>
        <p class="lead">
          打开本地文件夹，lorune 会直接读写其中的 Markdown、JSON 和 TXT 文件。<br />
          没有账号，没有云端，文件始终留在你的电脑里。
        </p>

        <div class="actions">
          <button
            class="btn btn-primary main-action"
            type="button"
            disabled={app.loadingWorkspace}
            onclick={() => void chooseAndAddFolders()}
          >
            {#if app.loadingWorkspace}
              <span class="button-spinner" aria-hidden="true"></span>
              正在打开…
            {:else}
              <Icon name="folder-open" size={15} />
              打开文件夹
            {/if}
          </button>

          {#if recentFolders > 0}
            <button class="recent-action" type="button" disabled={startingUp} onclick={() => void openRecent()}>
              <span>{startingUp ? '正在恢复…' : '继续上次的工作区'}</span>
              <small>{recentFolders} 个文件夹</small>
            </button>
          {/if}
        </div>

        <p class="hint">
          <Icon name="lock" size={12} />
          <span>支持 Markdown、JSON、TXT · 可同时打开多个文件夹</span>
        </p>
      </section>
    {:else}
      <section class="panel workspace-panel" aria-labelledby="workspace-title">
        <p class="eyebrow">工作区</p>
        <h1 id="workspace-title">选择一份文档</h1>
        <p class="lead">
          已打开 {app.workspaces.length} 个文件夹、{totalFiles.toLocaleString('zh-CN')} 个文件。<br />
          从左侧展开文件夹并选择文件，或在这里新建一篇。
        </p>

        <div class="quick-create" aria-label="新建文件">
          <button class="btn btn-primary quick-primary" type="button" onclick={() => openCreate('markdown')}>
            <Icon name="plus" size={14} />
            新建 Markdown
          </button>
          <button class="btn quick-secondary" type="button" onclick={() => openCreate('json')}>
            <Icon name="braces" size={14} />
            JSON
          </button>
          <button class="btn quick-secondary" type="button" onclick={() => openCreate('text')}>
            <Icon name="file" size={14} />
            纯文本
          </button>
        </div>

        <div class="workspace-list" aria-label="已打开的文件夹">
          {#each app.workspaces as workspace (workspace.root)}
            <div class="workspace-row" title={workspace.root}>
              <Icon name="folder" size={14} />
              <span class="workspace-name">{workspace.name}</span>
              <span class="workspace-count">{workspace.fileCount.toLocaleString('zh-CN')} 个文件</span>
              <span class="workspace-path">{workspace.root}</span>
            </div>
          {/each}
        </div>

        <p class="hint">
          <Icon name="file-plus" size={12} />
          <span>可在左上角随时添加更多文件夹，已有文件夹会一直保留在文件栏中。</span>
        </p>
      </section>
    {/if}
  </div>
</div>

<style>
  .welcome {
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    background: var(--bg);
  }

  .welcome-inner {
    display: grid;
    place-items: center;
    min-height: 100%;
    padding: 32px 32px 72px;
  }

  .panel {
    width: min(560px, 100%);
  }

  .empty-panel {
    margin-top: -2vh;
  }

  .panel .eyebrow {
    margin: 0 0 14px;
    color: var(--text-faint);
    font-family: var(--font-ui);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.14em;
    line-height: 1.4;
  }

  h1 {
    margin: 0;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: 27px;
    font-weight: 650;
    line-height: 1.35;
    letter-spacing: -0.03em;
  }

  .lead {
    max-width: 500px;
    margin: 13px 0 0;
    color: var(--text-muted);
    font-size: 13px;
    line-height: 1.9;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 18px;
    margin-top: 26px;
  }

  .main-action {
    height: 36px;
    padding: 0 15px;
    border-radius: 6px;
    box-shadow: none;
    font-size: 13px;
  }

  .main-action:hover {
    box-shadow: none;
  }

  .button-spinner {
    width: 13px;
    height: 13px;
    border: 1.5px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  .recent-action {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    padding: 3px 0;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.45;
    text-align: left;
  }

  .recent-action:hover:not(:disabled) {
    color: var(--text-strong);
  }

  .recent-action small {
    color: var(--text-faint);
    font-size: 10.5px;
  }

  .hint {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin: 34px 0 0;
    padding-top: 14px;
    border-top: 1px solid var(--border);
    color: var(--text-faint);
    font-size: 11px;
    line-height: 1.7;
  }

  .hint :global(.icon) {
    flex: none;
    margin-top: 2px;
  }

  .quick-create {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 24px;
  }

  .quick-create .btn {
    height: 32px;
    padding: 0 11px;
    border: 1px solid var(--border);
    border-radius: 6px;
    box-shadow: none;
    font-size: 12px;
    font-weight: 500;
  }

  .quick-create .quick-primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-contrast);
  }

  .quick-create .quick-primary:hover {
    background: var(--accent-strong);
  }

  .quick-create .quick-secondary {
    background: var(--bg);
    color: var(--text);
  }

  .quick-create .quick-secondary:hover {
    border-color: var(--border-strong);
    background: var(--surface-hover);
  }

  .workspace-list {
    margin-top: 30px;
    border-top: 1px solid var(--border);
  }

  .workspace-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 11px 1px;
    border-bottom: 1px solid var(--border);
    color: var(--text-muted);
    font-size: 12px;
  }

  .workspace-row :global(.icon) {
    flex: none;
    color: var(--text-faint);
  }

  .workspace-name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--text-strong);
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .workspace-count {
    flex: none;
    color: var(--text-faint);
    font-size: 10.5px;
    white-space: nowrap;
  }

  .workspace-path {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-faint);
    font-family: var(--font-mono);
    font-size: 10px;
    text-align: right;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @media (max-width: 620px) {
    .welcome-inner {
      padding: 28px 22px 52px;
    }

    .workspace-path {
      display: none;
    }
  }
</style>
