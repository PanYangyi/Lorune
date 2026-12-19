<script lang="ts">
  import { app } from '../state/app.svelte';
  import { countLines, countWords, formatClock } from '../utils/text';
  import Icon from './Icon.svelte';

  const doc = $derived(app.activeDoc);
  const words = $derived(doc ? countWords(doc.content) : 0);
  const lines = $derived(doc ? countLines(doc.content) : 0);
  const relativeParts = $derived(doc ? doc.relativePath.split(/[\\/]/).filter(Boolean) : []);
  const saveState = $derived.by(() => {
    if (!doc) return { label: '', tone: 'idle' as const };
    if (doc.conflict) return { label: '文件有变化，等待确认', tone: 'conflict' as const };
    if (doc.saving) return { label: '保存中…', tone: 'busy' as const };
    if (doc.saveError) return { label: '保存失败，点此重试', tone: 'error' as const };
    if (doc.dirty) {
      return app.preferences.autoSave
        ? { label: '等待自动保存…', tone: 'unsaved' as const }
        : { label: '有未保存的更改', tone: 'unsaved' as const };
    }
    if (doc.savedAt) return { label: `已保存 ${formatClock(doc.savedAt)}`, tone: 'saved' as const };
    return { label: '已保存', tone: 'saved' as const };
  });
</script>

{#if doc}
  <footer class="status-bar" aria-label="文档状态">
    <div class="path" title={doc.path}>
      {#if app.workspace}
        <span class="folder-icon"><Icon name="folder" size={12} /></span>
        <span class="root-name">{app.workspace.name}</span>
      {/if}
      {#each relativeParts as part, index (index)}
        <span class="slash" aria-hidden="true">/</span>
        <span class="part" class:current={index === relativeParts.length - 1}>{part}</span>
      {/each}
    </div>

    <div class="facts">
      <span class="counts" title="按中文字符与拉丁词估算">
        {words.toLocaleString('zh-CN')} 字 <span class="middot" aria-hidden="true">·</span>
        {lines.toLocaleString('zh-CN')} 行
      </span>
      <button
        class="save-state {saveState.tone}"
        type="button"
        title={doc.saveError ?? '立即保存（⌘/Ctrl+S）'}
        aria-label={`${saveState.label}，点击立即保存`}
        onclick={() => void app.saveActive(true)}
      >
        {#if saveState.tone === 'busy'}
          <span class="spinner" aria-hidden="true"></span>
        {:else if saveState.tone === 'error'}
          <Icon name="alert-triangle" size={12} />
        {:else if saveState.tone === 'conflict'}
          <Icon name="alert-triangle" size={12} />
        {:else}
          <span class="dot" aria-hidden="true"></span>
        {/if}
        <span>{saveState.label}</span>
      </button>
    </div>
  </footer>
{/if}

<style>
  .status-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    height: 29px;
    padding: 0 14px 0 16px;
    gap: 18px;
    border-top: 1px solid var(--border);
    background: var(--bg-elev);
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 1;
    user-select: none;
  }

  .path {
    display: flex;
    align-items: center;
    min-width: 0;
    gap: 5px;
    white-space: nowrap;
    overflow: hidden;
    color: var(--text-muted);
  }

  .folder-icon {
    display: inline-flex;
    color: var(--text-faint);
    margin-right: 1px;
  }

  .root-name,
  .part {
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 230px;
  }

  .root-name {
    color: var(--text);
    font-weight: 560;
  }

  .slash {
    color: var(--text-faint);
    opacity: 0.65;
  }

  .part {
    color: var(--text-muted);
  }

  .part.current {
    color: var(--text);
    font-weight: 520;
  }

  .facts {
    display: flex;
    align-items: center;
    flex: none;
    gap: 15px;
  }

  .counts {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .middot {
    padding: 0 1px;
    color: var(--text-faint);
  }

  .save-state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 270px;
    height: 22px;
    padding: 0 7px;
    border-radius: 5px;
    color: var(--text-muted);
    font-size: 11.5px;
    white-space: nowrap;
    transition:
      background-color 0.15s ease,
      color 0.15s ease;
  }

  .save-state:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .save-state span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dot {
    width: 5px;
    height: 5px;
    flex: none;
    border-radius: 50%;
    background: var(--success);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--success) 13%, transparent);
  }

  .save-state.unsaved .dot {
    background: var(--warning);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--warning) 14%, transparent);
  }

  .save-state.unsaved {
    color: var(--warning);
  }

  .save-state.conflict,
  .save-state.error {
    color: var(--danger);
  }

  .save-state.busy {
    color: var(--text-muted);
  }

  .spinner {
    display: inline-block;
    width: 9px;
    height: 9px;
    flex: none;
    border: 1.5px solid color-mix(in srgb, var(--text-muted) 35%, transparent);
    border-top-color: var(--accent);
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 860px) {
    .path {
      display: none;
    }

    .status-bar {
      justify-content: flex-end;
    }
  }
</style>
