<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../state/app.svelte';
  import type { FileNode } from '../types';
  import { fileNameOf, isPathInsideRoot, kindOfFileName } from '../utils/paths';
  import Icon from './Icon.svelte';

  type Mode = 'folder' | 'rename' | 'move' | 'delete';

  interface Props {
    mode: Mode;
    node?: FileNode;
    root?: string;
    parent?: string | null;
    onClose: () => void;
    onDone: () => void;
  }

  interface FolderChoice {
    path: string;
    label: string;
  }

  let { mode, node, root = '', parent = null, onClose, onDone }: Props = $props();

  let name = $state('');
  let destination = $state('');
  let error = $state('');
  let busy = $state(false);
  let nameInput = $state<HTMLInputElement>();
  let destinationSelect = $state<HTMLSelectElement>();
  let confirmButton = $state<HTMLButtonElement>();

  const heading = $derived(
    mode === 'folder'
      ? '新建文件夹'
      : mode === 'rename'
        ? '重命名'
        : mode === 'move'
          ? '移动到…'
          : '移入废纸篓',
  );
  const targetLabel = $derived(
    parent
      ? `「${fileNameOf(parent)}」`
      : `「${app.workspaces.find((item) => item.root === root)?.name ?? '工作区'}」的根目录`,
  );

  const folderChoices = $derived.by<FolderChoice[]>(() => {
    if (mode !== 'move' || !node) return [];
    const choices: FolderChoice[] = [];
    const addFolders = (nodes: FileNode[], rootName: string, depth: number): void => {
      for (const entry of nodes) {
        if (!entry.isDir) continue;
        if (isPathInsideRoot(entry.path, node.path)) continue;
        choices.push({
          path: entry.path,
          label: `${'　'.repeat(depth)}${entry.name}`,
        });
        addFolders(entry.children ?? [], rootName, depth + 1);
      }
    };
    for (const workspace of app.workspaces) {
      choices.push({ path: workspace.root, label: `${workspace.name}（根目录）` });
      addFolders(workspace.entries, workspace.name, 1);
    }
    return choices;
  });

  onMount(() => {
    if (mode === 'rename' || mode === 'folder') {
      if (mode === 'rename') name = node?.name ?? '';
      nameInput?.focus();
      nameInput?.select();
    } else if (mode === 'move') {
      destinationSelect?.focus();
    } else {
      confirmButton?.focus();
    }
  });

  function validateName(value: string): string {
    if (!value) return '请先填写名称。';
    if (value === '.' || value === '..') return '这个名字不能使用。';
    if (value.length > 180) return '名称请控制在 180 个字符以内。';
    if (value.startsWith(' ') || value.endsWith(' ') || value.endsWith('.')) {
      return '名称不能以空格开头，也不能以空格或句点结尾。';
    }
    if (/[\\/:*?"<>|]/.test(value) || /[\u0000-\u001f]/.test(value)) {
      return '名称不能包含 / \\ : * ? " < > | 等字符。';
    }
    return '';
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    if (mode === 'folder' || mode === 'rename') {
      const value = name.trim();
      const problem = validateName(value);
      if (problem) {
        error = problem;
        return;
      }
      if (mode === 'rename' && node && !node.isDir && node.kind !== 'other' && kindOfFileName(value) === 'other') {
        error = '请保留可编辑文件的扩展名（Markdown、JSON 或文本）。';
        return;
      }
    }
    if (mode === 'move' && !destination) {
      error = '请选择要移动到的位置。';
      return;
    }
    error = '';
    busy = true;
    let ok = false;
    if (mode === 'folder') {
      ok = await app.createFolderAt(root, parent, name.trim());
    } else if (mode === 'rename' && node) {
      ok = await app.renamePath(node.path, name.trim());
    } else if (mode === 'move' && node) {
      ok = await app.movePath(node.path, destination);
    } else if (mode === 'delete' && node) {
      ok = await app.trashPath(node.path);
    }
    busy = false;
    if (ok) {
      onDone();
    } else if (!error) {
      error = '操作没有完成，请查看窗口底部的提示。';
    }
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !busy) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="modal-layer">
  <button
    class="scrim"
    type="button"
    aria-label={`关闭${heading}窗口`}
    onclick={() => !busy && onClose()}
  ></button>
  <div class="manage-card" role="dialog" aria-modal="true" aria-labelledby="manage-title">
    <header class="card-head">
      <div>
        <span class="eyebrow">
          {mode === 'delete'
            ? '可恢复操作'
            : mode === 'move'
              ? '整理位置'
              : mode === 'rename'
                ? '修改名称'
                : '本地文件夹'}
        </span>
        <h2 id="manage-title">{heading}</h2>
      </div>
      <button
        class="icon-btn icon-btn-sm"
        type="button"
        aria-label="关闭"
        disabled={busy}
        onclick={onClose}
      >
        <Icon name="x" size={16} />
      </button>
    </header>

    <form onsubmit={submit}>
      {#if mode === 'folder' || mode === 'rename'}
        <label class="field-label" for="manage-name">
          {mode === 'folder' ? '文件夹名称' : `「${node?.name ?? ''}」的新名称`}
        </label>
        <input
          id="manage-name"
          bind:this={nameInput}
          bind:value={name}
          class="field"
          class:invalid={Boolean(error)}
          type="text"
          maxlength="180"
          autocomplete="off"
          spellcheck="false"
          oninput={() => {
            if (error) error = '';
          }}
        />
        <p class="field-hint">
          {#if mode === 'folder'}
            创建在 {targetLabel} 内，不会上传到网络。
          {:else}
            可以连同扩展名一起修改；已打开的标签页会同步更新。
          {/if}
        </p>
      {:else if mode === 'move' && node}
        <p class="summary">
          将「<strong>{node.name}</strong>」从当前位置移动到：
        </p>
        <label class="field-label" for="manage-destination">目标文件夹</label>
        <select
          id="manage-destination"
          bind:this={destinationSelect}
          class="field select-field"
          bind:value={destination}
          aria-label="选择目标文件夹"
        >
          <option value="" disabled>选择目标文件夹…</option>
          {#each folderChoices as choice (choice.path)}
            <option value={choice.path}>{choice.label}</option>
          {/each}
        </select>
        <p class="field-hint">只会移动本地文件；已经打开的标签页会一起更新位置。</p>
      {:else if mode === 'delete' && node}
        <p class="summary">
          将{node.isDir ? '文件夹' : '文件'}「<strong>{node.name}</strong>」移入系统废纸篓？
        </p>
        {#if node.isDir}
          <p class="field-hint warning">其中的文件和子文件夹也会一起移入废纸篓。</p>
        {/if}
        <p class="field-hint">可以在系统的废纸篓中恢复；未保存或正在冲突中的文件需要先处理。</p>
      {/if}

      {#if error}
        <p class="form-error" role="alert">
          <Icon name="alert-triangle" size={13} /> {error}
        </p>
      {/if}

      <footer class="card-actions">
        <span class="local-hint"><Icon name="lock" size={12} /> 所有操作只作用于本地</span>
        <div class="action-buttons">
          <button class="btn btn-ghost" type="button" disabled={busy} onclick={onClose}>
            取消
          </button>
          {#if mode === 'delete'}
            <button
              bind:this={confirmButton}
              class="btn btn-danger"
              type="submit"
              disabled={busy}
            >
              <Icon name="trash" size={13} />
              {busy ? '正在移入…' : '移入废纸篓'}
            </button>
          {:else}
            <button class="btn btn-primary" type="submit" disabled={busy}>
              {#if busy}
                正在处理…
              {:else if mode === 'rename'}
                确认重命名
              {:else if mode === 'move'}
                确认移动
              {:else}
                创建文件夹
              {/if}
            </button>
          {/if}
        </div>
      </footer>
    </form>
  </div>
</div>

<style>
  .modal-layer {
    position: fixed;
    inset: 0;
    z-index: 100;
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
    background: rgba(0, 0, 0, 0.24);
    backdrop-filter: blur(2px);
  }

  .manage-card {
    position: relative;
    width: min(460px, 100%);
    max-height: calc(100vh - 40px);
    overflow-y: auto;
    padding: 24px 24px 20px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface-raised);
    box-shadow: var(--shadow);
  }

  .card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 20px;
  }

  .eyebrow {
    color: var(--text-faint);
    font-size: 11px;
    letter-spacing: 0.04em;
  }

  h2 {
    margin: 4px 0 0;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: 21px;
    font-weight: 650;
    letter-spacing: -0.015em;
    line-height: 1.3;
  }

  .field-label {
    display: block;
    margin-bottom: 7px;
    color: var(--text-muted);
    font-size: 11.5px;
    font-weight: 600;
  }

  .field.invalid {
    border-color: var(--danger);
  }

  .field-hint {
    margin: 8px 0 0;
    color: var(--text-faint);
    font-size: 11.5px;
    line-height: 1.55;
  }

  .field-hint.warning {
    color: var(--text);
    font-weight: 550;
  }

  .summary {
    margin: 0 0 15px;
    color: var(--text);
    font-size: 13px;
    line-height: 1.65;
  }

  .summary strong {
    color: var(--text-strong);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .form-error {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin: 12px 0 0;
    color: var(--danger);
    font-size: 12px;
    line-height: 1.5;
  }

  .card-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 22px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }

  .local-hint {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    color: var(--text-faint);
    font-size: 11px;
  }

  .action-buttons {
    display: flex;
    align-items: center;
    flex: none;
    gap: 8px;
  }

  .btn-danger {
    gap: 6px;
  }
</style>
