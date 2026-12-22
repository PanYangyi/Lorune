<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../state/app.svelte';
  import Icon from './Icon.svelte';

  type Kind = 'markdown' | 'json' | 'text';

  let name = $state('');
  let kind = $state<Kind>(app.newFileKind);
  let error = $state('');
  let busy = $state(false);
  let input = $state<HTMLInputElement>();
  let targetRoot = $state(app.newFileRoot ?? app.workspaces[0]?.root ?? '');
  let targetParent = $state(app.newFileParent ?? null);

  const kinds: { id: Kind; label: string; ext: string; blurb: string; icon: 'file-text' | 'braces' | 'file' }[] = [
    { id: 'markdown', label: 'Markdown', ext: '.md', blurb: '写作与阅读', icon: 'file-text' },
    { id: 'json', label: 'JSON', ext: '.json', blurb: '配置与数据', icon: 'braces' },
    { id: 'text', label: '纯文本', ext: '.txt', blurb: '笔记与草稿', icon: 'file' },
  ];

  const trimmed = $derived(name.trim());
  const extension = $derived(kinds.find((item) => item.id === kind)?.ext ?? '.txt');
  const willAppend = $derived(
    trimmed.length > 0 && !trimmed.startsWith('.') && !trimmed.includes('.'),
  );
  const previewName = $derived(willAppend ? `${trimmed}${extension}` : trimmed);
  const targetName = $derived(
    app.workspaces.find((workspace) => workspace.root === targetRoot)?.name ?? '当前文件夹',
  );
  const targetLabel = $derived(
    targetParent
      ? `「${targetParent.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '当前'}」文件夹`
      : `「${targetName}」的根目录`,
  );

  onMount(() => {
    input?.focus();
  });

  function validate(): string {
    if (!trimmed) return '请先给文件起一个名字。';
    if (trimmed === '.' || trimmed === '..') return '这个名字不能用作文件名。';
    if (trimmed.length > 180) return '文件名太长了，请控制在 180 个字符以内。';
    if (trimmed.startsWith(' ') || trimmed.endsWith(' ') || trimmed.endsWith('.')) {
      return '文件名不能以空格开头，也不能以空格或句点结尾。';
    }
    if (/[\\/:*?"<>|]/.test(trimmed) || /[\u0000-\u001f]/.test(trimmed)) {
      return '文件名不能包含 / \\ : * ? " < > | 等字符。';
    }
    return '';
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const problem = validate();
    if (problem) {
      error = problem;
      return;
    }
    error = '';
    busy = true;
    const created = await app.createFile(trimmed, kind, targetRoot, targetParent);
    busy = false;
    if (created) app.closeNewFileModal();
  }
</script>

{#if app.newFileOpen}
<div class="modal-layer">
  <button
    class="scrim"
    type="button"
    aria-label="关闭新建文件窗口"
    onclick={() => app.closeNewFileModal()}
  ></button>
  <div class="new-file-card" role="dialog" aria-modal="true" aria-labelledby="new-file-title">
    <header class="card-head">
      <div class="card-title-wrap">
        <span class="title-emblem"><Icon name="file-plus" size={19} /></span>
        <div>
          <span class="eyebrow">本地文件</span>
          <h2 id="new-file-title">新建文件</h2>
        </div>
      </div>
      <button class="icon-btn" type="button" aria-label="关闭" onclick={() => app.closeNewFileModal()}>
        <Icon name="x" size={17} />
      </button>
    </header>

    <form onsubmit={submit}>
      <label class="field-label" for="new-file-name">文件名</label>
      <div class="name-field" class:invalid={Boolean(error)}>
        <input
          id="new-file-name"
          bind:this={input}
          bind:value={name}
          class="name-input"
          type="text"
          placeholder="例如：周记"
          autocomplete="off"
          spellcheck="false"
          maxlength="180"
          oninput={() => {
            if (error) error = '';
          }}
        />
        {#if previewName}
          <span class="name-preview">{previewName}</span>
        {/if}
      </div>
      {#if error}
        <p class="form-error" role="alert"><Icon name="alert-triangle" size={13} /> {error}</p>
      {:else}
        <p class="field-hint">
          {#if willAppend}
            会自动补全 {extension} 后缀。
          {:else if trimmed.includes('.')}
            保留你填写的后缀，并按对应类型打开。
          {:else}
            文件会创建在{targetLabel}。
          {/if}
        </p>
      {/if}

      {#if app.workspaces.length > 1}
        <label class="root-field">
          <span class="field-label">保存位置</span>
          <select
            class="field root-select"
            bind:value={targetRoot}
            onchange={() => (targetParent = null)}
            aria-label="选择新文件所属的工作区文件夹"
          >
            {#each app.workspaces as workspace (workspace.root)}
              <option value={workspace.root}>{workspace.name} — {workspace.root}</option>
            {/each}
          </select>
        </label>
      {/if}

      <fieldset class="kind-fieldset">
        <legend class="field-label">文件类型</legend>
        <div class="kind-grid">
          {#each kinds as option (option.id)}
            <button
              class="kind-option"
              class:selected={kind === option.id}
              type="button"
              aria-pressed={kind === option.id}
              onclick={() => (kind = option.id)}
            >
              <span class="kind-icon"><Icon name={option.icon} size={17} /></span>
              <span class="kind-copy">
                <strong>{option.label}</strong>
                <small>{option.blurb}</small>
              </span>
              <span class="kind-ext">{option.ext}</span>
            </button>
          {/each}
        </div>
      </fieldset>

      <footer class="card-actions">
        <span class="local-hint"><Icon name="lock" size={12} /> 只保存在本地文件夹</span>
        <div class="action-buttons">
          <button class="btn btn-ghost" type="button" onclick={() => app.closeNewFileModal()}>取消</button>
          <button class="btn btn-primary" type="submit" disabled={busy || !trimmed}>
            {#if busy}
              <span class="mini-spinner" aria-hidden="true"></span> 正在创建
            {:else}
              <Icon name="plus" size={14} /> 创建并打开
            {/if}
          </button>
        </div>
      </footer>
    </form>
  </div>
</div>
{/if}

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
    background: color-mix(in srgb, #1b1c17 38%, transparent);
    backdrop-filter: blur(3px);
    animation: fade-in 0.2s ease both;
  }

  .new-file-card {
    position: relative;
    width: min(516px, 100%);
    max-height: calc(100vh - 40px);
    overflow-y: auto;
    padding: 25px 26px 22px;
    border: 1px solid var(--border);
    border-radius: 18px;
    background:
      radial-gradient(ellipse at 100% 0%, var(--accent-soft), transparent 42%),
      var(--surface-raised);
    box-shadow: var(--shadow);
    animation: pop-in 0.22s var(--ease) both;
  }

  .card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 23px;
  }

  .card-title-wrap {
    display: flex;
    gap: 12px;
    align-items: flex-start;
  }

  .title-emblem {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 39px;
    height: 39px;
    margin-top: 2px;
    border: 1px solid color-mix(in srgb, var(--accent) 22%, transparent);
    border-radius: 11px;
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  h2 {
    margin: 3px 0 0;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 25px;
    font-weight: 700;
    letter-spacing: -0.02em;
    line-height: 1.25;
  }

  .field-label {
    display: block;
    margin-bottom: 7px;
    padding: 0;
    color: var(--text-muted);
    font-size: 11.5px;
    font-weight: 650;
    letter-spacing: 0.03em;
  }

  .name-field {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 43px;
    padding: 0 11px 0 13px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--field-bg);
    transition:
      border-color 0.15s ease,
      box-shadow 0.15s ease;
  }

  .name-field:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .name-field.invalid {
    border-color: var(--danger);
  }

  .name-input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    background: transparent;
    outline: none;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 17px;
    font-weight: 500;
  }

  .name-input::placeholder {
    color: var(--text-faint);
    font-weight: 400;
  }

  .name-preview {
    max-width: 46%;
    padding-left: 8px;
    overflow: hidden;
    border-left: 1px solid var(--border);
    color: var(--text-faint);
    font-family: var(--font-mono);
    font-size: 10px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .field-hint,
  .form-error {
    display: flex;
    align-items: center;
    gap: 5px;
    min-height: 29px;
    margin: 0;
    padding-top: 7px;
    color: var(--text-faint);
    font-size: 11.5px;
    line-height: 1.45;
  }

  .form-error {
    color: var(--danger);
  }

  .kind-fieldset {
    min-width: 0;
    margin: 16px 0 0;
    padding: 0;
    border: 0;
  }

  .root-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    margin-top: 14px;
  }

  .root-field .field-label {
    margin-bottom: 2px;
  }

  .root-select {
    width: 100%;
    height: 36px;
    padding: 0 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--field-bg);
    color: var(--text);
    font-size: 12px;
  }

  .kind-fieldset .field-label {
    padding: 0;
  }

  .kind-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .kind-option {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 78px;
    padding: 11px 11px 10px 10px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: color-mix(in srgb, var(--surface) 72%, transparent);
    text-align: left;
    transition:
      border-color 0.15s ease,
      background-color 0.15s ease,
      transform 0.15s var(--ease);
  }

  .kind-option:hover {
    border-color: var(--border-strong);
    background: var(--surface);
  }

  .kind-option.selected {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent-soft) 62%, var(--surface-raised));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 15%, transparent);
  }

  .kind-icon {
    color: var(--text-muted);
  }

  .kind-option.selected .kind-icon {
    color: var(--accent-strong);
  }

  .kind-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .kind-copy strong {
    color: var(--text-strong);
    font-size: 12.5px;
    font-weight: 650;
  }

  .kind-copy small {
    color: var(--text-faint);
    font-size: 10.5px;
    white-space: nowrap;
  }

  .kind-ext {
    position: absolute;
    right: 8px;
    top: 6px;
    color: var(--text-faint);
    font-family: var(--font-mono);
    font-size: 9px;
  }

  .kind-option.selected .kind-ext {
    color: var(--accent-strong);
  }

  .card-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    margin-top: 24px;
    padding-top: 17px;
    border-top: 1px solid var(--border);
  }

  .local-hint {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-faint);
    font-size: 11px;
  }

  .action-buttons {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .mini-spinner {
    width: 12px;
    height: 12px;
    border: 1.6px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  @media (max-width: 480px) {
    .new-file-card {
      padding: 20px;
    }

    .kind-grid {
      grid-template-columns: 1fr;
    }

    .kind-option {
      min-height: 52px;
    }

    .card-actions {
      align-items: flex-end;
      flex-direction: column;
    }
  }
</style>
