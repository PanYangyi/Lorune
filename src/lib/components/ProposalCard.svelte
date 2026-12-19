<script lang="ts">
  import type { Proposal } from '../types';
  import { applyProposal, dismissProposal } from '../agent';
  import Icon from './Icon.svelte';

  interface Props {
    docId: string;
    proposal: Proposal;
  }

  let { docId, proposal }: Props = $props();

  function excerpt(text: string): string {
    const limit = 1600;
    return text.length > limit ? `${text.slice(0, limit)}\n…` : text;
  }

  const statusLabel = $derived(
    proposal.status === 'applied'
      ? '已应用 · 可在编辑器中撤销'
      : proposal.status === 'stale'
        ? '文档已变化，这份建议已失效'
        : proposal.status === 'dismissed'
          ? '已忽略'
          : '',
  );
</script>

<section class="proposal-card" class:applied={proposal.status === 'applied'} class:inactive={proposal.status !== 'pending'}>
  <header class="proposal-head">
    <span class="proposal-emblem"><Icon name="sparkles" size={15} /></span>
    <div class="proposal-heading">
      <span class="proposal-kicker">建议修改</span>
      <strong>{proposal.summary || '对文档的修改建议'}</strong>
    </div>
    <span class="edit-count">{proposal.edits.length} 处</span>
  </header>

  <details class="edit-details">
    <summary>
      <span>查看修改内容</span>
      <Icon name="chevron-down" size={13} />
    </summary>
    <div class="edit-list">
      {#each proposal.edits as edit, index (index)}
        <div class="edit-item">
          <div class="edit-label">修改 {index + 1}</div>
          <pre class="edit-old">{excerpt(edit.oldText)}</pre>
          <pre class="edit-new">{excerpt(edit.newText)}</pre>
        </div>
      {/each}
    </div>
  </details>

  {#if proposal.status === 'pending'}
    <div class="proposal-note">
      <Icon name="info" size={13} />
      <span>还没有写入文档。应用后仍可撤销。</span>
    </div>
    <footer class="proposal-actions">
      <button class="btn btn-ghost btn-sm" type="button" onclick={() => dismissProposal(docId, proposal.id)}>
        忽略
      </button>
      <button class="btn btn-primary btn-sm apply-button" type="button" onclick={() => applyProposal(docId, proposal.id)}>
        <Icon name="check" size={13} /> 应用修改
      </button>
    </footer>
  {:else if statusLabel}
    <div class="status-line" class:success={proposal.status === 'applied'}>
      <Icon
        name={proposal.status === 'applied' ? 'check-circle' : proposal.status === 'stale' ? 'alert-triangle' : 'info'}
        size={13}
      />
      <span>{statusLabel}</span>
    </div>
  {/if}
</section>

<style>
  .proposal-card {
    margin: 3px 0 13px;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--accent) 29%, var(--border));
    border-radius: 12px;
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--accent-soft) 45%, transparent), transparent 54%),
      var(--surface-raised);
    box-shadow: var(--shadow-soft);
  }

  .proposal-card.inactive {
    border-color: var(--border);
    background: var(--surface);
    box-shadow: none;
  }

  .proposal-card.applied {
    border-color: color-mix(in srgb, var(--success) 27%, var(--border));
  }

  .proposal-head {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 12px 12px 10px;
  }

  .proposal-emblem {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 7px;
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .proposal-heading {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .proposal-kicker {
    color: var(--accent-strong);
    font-size: 9.5px;
    font-weight: 650;
    letter-spacing: 0.12em;
  }

  .proposal-heading strong {
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 13px;
    font-weight: 650;
    line-height: 1.5;
  }

  .edit-count {
    flex: none;
    height: 21px;
    padding: 2px 6px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--surface) 75%, transparent);
    color: var(--text-muted);
    font-size: 10px;
    white-space: nowrap;
  }

  .edit-details {
    margin: 0 12px;
    border-top: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
  }

  .edit-details summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 9px 0;
    color: var(--text-muted);
    font-size: 11px;
    list-style: none;
    cursor: pointer;
    user-select: none;
  }

  .edit-details summary::-webkit-details-marker {
    display: none;
  }

  .edit-details summary:hover {
    color: var(--accent-strong);
  }

  .edit-details summary :global(.icon) {
    transition: transform 0.16s ease;
  }

  .edit-details[open] summary :global(.icon) {
    transform: rotate(180deg);
  }

  .edit-list {
    display: flex;
    flex-direction: column;
    gap: 9px;
    max-height: 290px;
    padding: 1px 0 11px;
    overflow-y: auto;
  }

  .edit-item {
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--field-bg);
  }

  .edit-label {
    padding: 5px 8px;
    border-bottom: 1px solid var(--border);
    color: var(--text-faint);
    font-size: 9.5px;
    letter-spacing: 0.06em;
  }

  .edit-old,
  .edit-new {
    max-height: 150px;
    margin: 0;
    padding: 8px 9px;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
    font-size: 10.5px;
    line-height: 1.65;
  }

  .edit-old {
    border-bottom: 1px dashed var(--border);
    background: color-mix(in srgb, var(--danger-soft) 28%, transparent);
    color: color-mix(in srgb, var(--danger) 72%, var(--text));
  }

  .edit-new {
    background: color-mix(in srgb, var(--accent-soft) 35%, transparent);
    color: var(--text);
  }

  .proposal-note {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin: 0 12px;
    padding: 8px 0 1px;
    border-top: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
    color: var(--text-faint);
    font-size: 10.5px;
    line-height: 1.45;
  }

  .proposal-note :global(.icon) {
    margin-top: 1px;
    flex: none;
  }

  .proposal-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    padding: 9px 10px 11px;
  }

  .apply-button {
    padding: 0 11px;
  }

  .status-line {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 12px;
    padding: 8px 0 10px;
    border-top: 1px solid color-mix(in srgb, var(--border) 75%, transparent);
    color: var(--text-faint);
    font-size: 10.5px;
  }

  .status-line.success {
    color: var(--success);
  }
</style>
