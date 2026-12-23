<script lang="ts">
  import { app } from '../state/app.svelte';
  import Icon from './Icon.svelte';

  const doc = $derived(app.conflictDocId ? (app.findDoc(app.conflictDocId) ?? null) : null);
  const conflict = $derived(doc?.conflict ?? null);
  let busy = $state<'reload' | 'keep' | null>(null);
  let confirmDiscard = $state(false);

  async function reload(): Promise<void> {
    if (!doc || busy) return;
    busy = 'reload';
    try {
      await app.reloadDiskVersion(doc.id);
    } finally {
      busy = null;
    }
  }

  async function keep(): Promise<void> {
    if (!doc || busy) return;
    busy = 'keep';
    try {
      await app.keepLocalVersion(doc.id);
    } finally {
      busy = null;
    }
  }

  function discard(): void {
    if (!doc) return;
    app.forceCloseDoc(doc.id);
  }

  function formattedSize(chars: number): string {
    return new Intl.NumberFormat('zh-CN').format(chars);
  }
</script>

{#if doc && conflict}
  <div class="modal-layer">
    <button
      class="scrim"
      type="button"
      aria-label="稍后处理"
      onclick={() => app.dismissConflict()}
    ></button>
    <div class="conflict-card" role="alertdialog" aria-modal="true" aria-labelledby="conflict-title">
      <div class="warn-emblem"><Icon name="alert-triangle" size={25} /></div>
      <span class="eyebrow">需要你的决定</span>
      <h2 id="conflict-title">
        {conflict.kind === 'missing' ? '磁盘上的文件不见了' : '磁盘上出现了另一个版本'}
      </h2>
      <p class="lead">
        {#if conflict.kind === 'missing'}
          「{doc.name}」已从文件夹中被移除或改名。你还可以把编辑器里的内容重新写回磁盘。
        {:else}
          「{doc.name}」在你编辑期间被其他程序修改了。lorune 没有覆盖任何一方，请选择要保留的内容。
        {/if}
      </p>

      <div class="file-facts">
        <span class="fact-icon"><Icon name="file-text" size={15} /></span>
        <div class="fact-copy">
          <strong>{doc.relativePath}</strong>
          <small>你的版本 · {formattedSize(doc.content.length)} 个字符 · 尚未写入磁盘</small>
        </div>
      </div>

      {#if conflict.kind === 'changed'}
        <div class="conflict-note">
          <Icon name="info" size={14} />
          <span>载入磁盘版本会放弃编辑器里的修改；保留我的版本会覆盖磁盘上的新内容。</span>
        </div>
      {/if}

      <div class="decision-grid">
        {#if conflict.kind === 'changed'}
          <button class="decision" type="button" disabled={busy !== null} onclick={() => void reload()}>
            <span class="decision-icon"><Icon name="rotate-ccw" size={17} /></span>
            <span>
              <strong>{busy === 'reload' ? '正在载入…' : '载入磁盘版本'}</strong>
              <small>放弃当前编辑器中的修改</small>
            </span>
          </button>
        {/if}
        <button
          class="decision keep"
          type="button"
          disabled={busy !== null}
          onclick={() => void keep()}
        >
          <span class="decision-icon"><Icon name="save" size={17} /></span>
          <span>
            <strong>{busy === 'keep' ? '正在保存…' : conflict.kind === 'missing' ? '重建文件并保留我的内容' : '保留我的版本'}</strong>
            <small>{conflict.kind === 'missing' ? '在原位置重新创建文件' : '用你的内容覆盖磁盘版本'}</small>
          </span>
        </button>
      </div>

      <footer class="conflict-footer">
        {#if confirmDiscard}
          <span class="discard-warning">当前内容将丢失，且无法撤销。</span>
          <button class="btn btn-ghost btn-sm" type="button" onclick={() => (confirmDiscard = false)}>
            再想想
          </button>
          <button class="btn btn-danger btn-sm" type="button" onclick={discard}>确认放弃</button>
        {:else}
          <button class="btn btn-ghost btn-sm" type="button" onclick={() => app.dismissConflict()}>
            稍后处理
          </button>
          <button class="discard-link" type="button" onclick={() => (confirmDiscard = true)}>
            不保存并关闭此文件
          </button>
        {/if}
      </footer>
    </div>
  </div>
{/if}

<style>
  .modal-layer {
    position: fixed;
    inset: 0;
    z-index: 120;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }

  .scrim {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    background: color-mix(in srgb, #1b1c17 42%, transparent);
    backdrop-filter: blur(3px);
    animation: fade-in 0.2s ease both;
  }

  .conflict-card {
    position: relative;
    width: min(548px, 100%);
    padding: 27px 28px 20px;
    border: 1px solid color-mix(in srgb, var(--warning) 35%, var(--border));
    border-radius: 17px;
    background:
      radial-gradient(ellipse at 100% 0%, var(--warning-soft), transparent 37%),
      var(--surface-raised);
    box-shadow: var(--shadow);
    animation: pop-in 0.22s var(--ease) both;
  }

  .warn-emblem {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 46px;
    height: 46px;
    margin-bottom: 13px;
    border: 1px solid color-mix(in srgb, var(--warning) 28%, transparent);
    border-radius: 13px;
    background: var(--warning-soft);
    color: var(--warning);
  }

  h2 {
    margin: 5px 0 10px;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 26px;
    line-height: 1.28;
    letter-spacing: -0.02em;
  }

  .lead {
    margin: 0 0 19px;
    color: var(--text-muted);
    font-size: 13px;
    line-height: 1.72;
  }

  .file-facts {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 11px 12px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
  }

  .fact-icon {
    color: var(--accent-strong);
  }

  .fact-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 2px;
  }

  .fact-copy strong {
    overflow: hidden;
    color: var(--text-strong);
    font-size: 12.5px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fact-copy small {
    color: var(--text-faint);
    font-size: 11px;
  }

  .conflict-note {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin-top: 11px;
    padding: 8px 10px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--warning-soft) 62%, transparent);
    color: var(--warning);
    font-size: 11.5px;
    line-height: 1.55;
  }

  .conflict-note :global(.icon) {
    margin-top: 2px;
  }

  .decision-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: 8px;
    margin-top: 16px;
  }

  .decision {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    min-height: 79px;
    padding: 12px 11px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    text-align: left;
    transition:
      border-color 0.15s ease,
      background-color 0.15s ease,
      transform 0.15s var(--ease);
  }

  .decision:hover:not(:disabled) {
    border-color: var(--border-strong);
    background: var(--surface-hover);
  }

  .decision.keep {
    border-color: color-mix(in srgb, var(--accent) 37%, var(--border));
    background: color-mix(in srgb, var(--accent-soft) 40%, var(--surface));
  }

  .decision.keep:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--accent-soft);
  }

  .decision-icon {
    flex: none;
    margin-top: 1px;
    color: var(--text-muted);
  }

  .decision.keep .decision-icon {
    color: var(--accent-strong);
  }

  .decision > span:last-child {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .decision strong {
    color: var(--text-strong);
    font-size: 12.5px;
    font-weight: 650;
    line-height: 1.35;
  }

  .decision small {
    color: var(--text-faint);
    font-size: 10.5px;
    line-height: 1.45;
  }

  .conflict-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    min-height: 39px;
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--border);
  }

  .discard-link {
    margin-left: auto;
    color: var(--text-faint);
    font-size: 11px;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--text-faint) 55%, transparent);
    text-underline-offset: 3px;
  }

  .discard-link:hover {
    color: var(--danger);
  }

  .discard-warning {
    margin-right: auto;
    color: var(--danger);
    font-size: 11px;
  }
</style>
