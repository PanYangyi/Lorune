<script lang="ts">
  import { app } from '../state/app.svelte';
  import { chooseAndOpenFolder, refreshWorkspace } from '../actions';
  import { truncateMiddle } from '../utils/text';
  import type { FileNode } from '../types';
  import Icon from './Icon.svelte';

  interface Row {
    node: FileNode;
    depth: number;
    expanded: boolean;
    hasChildren: boolean;
  }

  let query = $state('');
  let expanded = $state<Record<string, boolean>>({});
  let lastRoot: string | null = null;
  let treeScroll = $state<HTMLElement | null>(null);

  const trimmedQuery = $derived(query.trim().toLowerCase());
  const filtering = $derived(trimmedQuery.length > 0);

  $effect(() => {
    const root = app.workspace?.root ?? null;
    if (root === lastRoot) return;
    lastRoot = root;
    query = '';
    const next: Record<string, boolean> = {};
    const tree = app.workspace;
    if (tree && tree.fileCount <= 100) {
      for (const entry of tree.entries) if (entry.isDir) next[entry.path] = true;
    }
    expanded = next;
    if (treeScroll) treeScroll.scrollTop = 0;
  });

  const rows = $derived.by<Row[]>(() => {
    const tree = app.workspace;
    if (!tree) return [];
    const result: Row[] = [];

    const collect = (nodes: FileNode[], depth: number, target: Row[]): boolean => {
      let anyMatched = false;
      for (const node of nodes) {
        const selfMatch =
          !filtering ||
          node.name.toLowerCase().includes(trimmedQuery) ||
          node.relativePath.toLowerCase().includes(trimmedQuery);
        if (node.isDir) {
          const children = node.children ?? [];
          const childRows: Row[] = [];
          const descendantMatched = children.length
            ? collect(children, depth + 1, childRows)
            : false;
          const show = !filtering || selfMatch || descendantMatched;
          if (!show) continue;
          const isExpanded = filtering ? true : Boolean(expanded[node.path]);
          target.push({
            node,
            depth,
            expanded: isExpanded,
            hasChildren: children.length > 0,
          });
          if (isExpanded && children.length > 0) target.push(...childRows);
          anyMatched = true;
        } else if (selfMatch) {
          target.push({ node, depth, expanded: false, hasChildren: false });
          anyMatched = true;
        }
      }
      return anyMatched;
    };

    collect(tree.entries, 0, result);
    return result;
  });

  async function toggleDir(row: Row): Promise<void> {
    if (filtering || !row.hasChildren) return;
    expanded = { ...expanded, [row.node.path]: !row.expanded };
  }

  async function activateRow(row: Row): Promise<void> {
    if (row.node.isDir) {
      await toggleDir(row);
      return;
    }
    await app.openFile(row.node);
  }

  function iconFor(node: FileNode): 'folder' | 'folder-open' | 'file-text' | 'braces' | 'file' {
    if (node.isDir) return expanded[node.path] || filtering ? 'folder-open' : 'folder';
    if (node.kind === 'markdown') return 'file-text';
    if (node.kind === 'json') return 'braces';
    return 'file';
  }

  const rootPath = $derived(app.workspace ? truncateMiddle(app.workspace.root, 35) : '');
</script>

<aside class="sidebar" aria-label="文件栏">
  <div class="workspace-header">
    <div class="workspace-topline">
      <span class="section-kicker">本地工作区</span>
      <button
        class="switch-workspace"
        type="button"
        title="打开另一个本地文件夹"
        onclick={() => void chooseAndOpenFolder()}
      >
        <Icon name="folder-open" size={13} />
        <span>切换</span>
      </button>
    </div>
    {#if app.workspace}
      <div class="workspace-card" title={app.workspace.root}>
        <span class="workspace-emblem"><Icon name="folder-open" size={19} /></span>
        <div class="workspace-copy">
          <strong>{app.workspace.name}</strong>
          <small>{rootPath}</small>
        </div>
      </div>
    {:else}
      <div class="workspace-card placeholder">
        <span class="workspace-emblem"><Icon name="folder" size={19} /></span>
        <div class="workspace-copy">
          <strong>还没有文件夹</strong>
          <small>文件只保存在你的电脑里</small>
        </div>
      </div>
    {/if}
  </div>

  <div class="filter-row">
    <label class="filter-box">
      <Icon name="search" size={14} />
      <input
        bind:value={query}
        type="search"
        placeholder="筛选文件名…"
        aria-label="筛选文件名"
        autocomplete="off"
        spellcheck="false"
        onkeydown={(event) => {
          if (event.key === 'Escape' && query) {
            event.stopPropagation();
            query = '';
          }
        }}
      />
      {#if query}
        <button type="button" aria-label="清空筛选" title="清空筛选" onclick={() => (query = '')}>
          <Icon name="x" size={12} />
        </button>
      {/if}
    </label>
    <button
      class="new-file-button"
      type="button"
      title="新建文件"
      aria-label="新建文件"
      disabled={!app.workspace}
      onclick={() => app.openNewFileModal()}
    >
      <Icon name="plus" size={17} />
    </button>
  </div>

  <div class="tree-head" class:filtering>
    <span>{filtering ? `筛选结果 · ${rows.length}` : '文件'}</span>
    <span class="tree-head-right">
      {#if app.workspace}
        <span>{app.workspace.fileCount} 个</span>
      {/if}
      <button
        class="icon-btn icon-btn-sm"
        class:spin-icon={app.treeLoading}
        type="button"
        title="刷新文件夹"
        aria-label="刷新文件夹"
        disabled={!app.workspace || app.treeLoading}
        onclick={() => void refreshWorkspace()}
      >
        <Icon name="refresh" size={14} />
      </button>
    </span>
  </div>

  {#if app.workspace?.truncated}
    <div class="truncated-note">文件夹内容较多，仅列出前 5000 项。</div>
  {/if}

  <div class="tree-scroll" bind:this={treeScroll}>
    {#if !app.workspace}
      <div class="empty-tree">
        <div class="empty-tree-mark"><Icon name="folder" size={28} /></div>
        <p>打开一个本地文件夹，<br />开始整理你的文字。</p>
        <button class="btn btn-secondary btn-sm" type="button" onclick={() => void chooseAndOpenFolder()}>
          选择文件夹
        </button>
      </div>
    {:else if rows.length === 0}
      <div class="empty-tree">
        {#if filtering}
          <div class="empty-tree-mark"><Icon name="search" size={26} /></div>
          <p>没有找到与「{query.trim()}」<br />匹配的文件。</p>
          <button class="btn btn-ghost btn-sm" type="button" onclick={() => (query = '')}>清空筛选</button>
        {:else}
          <div class="empty-tree-mark"><Icon name="file-plus" size={27} /></div>
          <p>这个文件夹里还没有文本文件。<br />写下一篇，或放入已有的文档。</p>
          <button class="btn btn-secondary btn-sm" type="button" onclick={() => app.openNewFileModal()}>
            <Icon name="plus" size={13} /> 新建文件
          </button>
        {/if}
      </div>
    {:else}
      <div class="tree" role="tree" aria-label="工作区文件">
        {#each rows as row (row.node.path)}
          <button
            class="tree-row"
            class:active={row.node.path === app.activeId}
            class:dir={row.node.isDir}
            class:unsupported={row.node.kind === 'other'}
            class:depth-1={row.depth > 0}
            style={`--depth:${row.depth}`}
            type="button"
            role="treeitem"
            aria-expanded={row.node.isDir ? row.expanded : undefined}
            aria-selected={row.node.path === app.activeId}
            title={row.node.kind === 'other' ? `${row.node.name} · 暂不支持编辑` : row.node.relativePath}
            onclick={() => void activateRow(row)}
          >
            <span class="chevron" class:open={row.expanded}>
              {#if row.node.isDir && row.hasChildren}
                <Icon name={row.expanded ? 'chevron-down' : 'chevron-right'} size={12} />
              {:else}
                <span class="chevron-spacer"></span>
              {/if}
            </span>
            <span class="node-icon" class:folder={row.node.isDir} class:markdown={row.node.kind === 'markdown'} class:json={row.node.kind === 'json'}>
              <Icon name={iconFor(row.node)} size={15} />
            </span>
            <span class="node-name">{row.node.name}</span>
            {#if row.node.isDir && row.node.children?.length}
              <span class="node-count">{row.node.children.length}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/if}
  </div>

  <div class="sidebar-footer">
    <span class="local-note" title="所有文件直接读写本地文件夹，不上传到云端">
      <Icon name="shield" size={13} />
      <span>本地文件 · 不上传</span>
    </span>
    <button class="footer-settings" type="button" title="外观与编辑偏好" onclick={() => app.openSettings('general')}>
      <Icon name="settings" size={14} />
    </button>
  </div>
</aside>

<style>
  .sidebar {
    display: flex;
    flex-direction: column;
    width: 264px;
    min-width: 264px;
    height: 100%;
    overflow: hidden;
    border-right: 1px solid var(--border);
    background: var(--sidebar-bg);
    user-select: none;
  }

  .workspace-header {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 17px 14px 11px;
  }

  .workspace-topline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 3px;
  }

  .section-kicker {
    color: var(--text-faint);
    font-size: 10px;
    font-weight: 650;
    letter-spacing: 0.13em;
  }

  .switch-workspace {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 25px;
    padding: 0 6px;
    border-radius: 6px;
    color: var(--text-muted);
    font-size: 11px;
    transition:
      color 0.15s ease,
      background-color 0.15s ease;
  }

  .switch-workspace:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .workspace-card {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 8px 10px;
    border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
    border-radius: 11px;
    background: color-mix(in srgb, var(--surface) 71%, transparent);
    box-shadow: 0 1px 0 color-mix(in srgb, var(--surface-raised) 60%, transparent) inset;
  }

  .workspace-card.placeholder {
    border-style: dashed;
    box-shadow: none;
  }

  .workspace-emblem {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 33px;
    height: 33px;
    flex: none;
    border-radius: 9px;
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .workspace-copy {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 1px;
  }

  .workspace-copy strong {
    overflow: hidden;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.01em;
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .workspace-copy small {
    overflow: hidden;
    color: var(--text-faint);
    font-family: var(--font-mono);
    font-size: 9.5px;
    letter-spacing: -0.01em;
    line-height: 1.45;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .filter-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 12px 10px;
  }

  .filter-box {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
    height: 31px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: color-mix(in srgb, var(--surface) 70%, transparent);
    color: var(--text-faint);
    transition:
      border-color 0.15s ease,
      background-color 0.15s ease,
      box-shadow 0.15s ease;
  }

  .filter-box:focus-within {
    border-color: var(--border-strong);
    background: var(--field-bg);
    box-shadow: 0 0 0 2px var(--focus-ring);
  }

  .filter-box input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font-size: 12px;
  }

  .filter-box input::placeholder {
    color: var(--text-faint);
  }

  .filter-box input::-webkit-search-cancel-button {
    display: none;
  }

  .filter-box button {
    display: inline-flex;
    padding: 3px;
    border-radius: 4px;
    color: var(--text-faint);
  }

  .filter-box button:hover {
    color: var(--text-strong);
  }

  .new-file-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 31px;
    height: 31px;
    flex: none;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-raised);
    color: var(--accent-strong);
    box-shadow: var(--shadow-soft);
    transition:
      background-color 0.15s ease,
      transform 0.12s ease;
  }

  .new-file-button:hover:not(:disabled) {
    background: var(--accent-soft);
  }

  .new-file-button:active:not(:disabled) {
    transform: translateY(1px);
  }

  .tree-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 14px 4px 18px;
    color: var(--text-muted);
    font-size: 10.5px;
    font-weight: 650;
    letter-spacing: 0.07em;
  }

  .tree-head-right {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-faint);
    font-size: 10px;
    font-weight: 500;
    letter-spacing: 0.01em;
  }

  .spin-icon :global(.icon) {
    animation: spin 0.9s linear infinite;
  }

  .truncated-note {
    margin: 0 13px 5px;
    padding: 6px 8px;
    border: 1px solid var(--warning-soft);
    border-radius: 7px;
    background: color-mix(in srgb, var(--warning-soft) 50%, transparent);
    color: var(--warning);
    font-size: 10.5px;
    line-height: 1.4;
  }

  .tree-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 8px 10px;
  }

  .tree {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .tree-row {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    min-width: 0;
    height: 30px;
    padding: 0 8px 0 calc(5px + var(--depth) * 14px);
    border-radius: 7px;
    color: var(--text-muted);
    font-size: 12.5px;
    text-align: left;
    transition:
      background-color 0.12s ease,
      color 0.12s ease;
  }

  .tree-row:hover {
    background: color-mix(in srgb, var(--surface-hover) 70%, transparent);
    color: var(--text-strong);
  }

  .tree-row.active {
    background: color-mix(in srgb, var(--accent-soft) 83%, transparent);
    color: var(--accent-strong);
    font-weight: 600;
  }

  .tree-row.unsupported {
    opacity: 0.52;
  }

  .tree-row.unsupported:hover {
    opacity: 0.72;
  }

  .chevron {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 13px;
    height: 20px;
    flex: none;
    color: var(--text-faint);
    transition: transform 0.15s ease;
  }

  .chevron-spacer {
    display: block;
    width: 12px;
  }

  .node-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    color: var(--text-muted);
  }

  .node-icon.folder {
    color: var(--warning);
    opacity: 0.85;
  }

  .node-icon.markdown {
    color: var(--accent);
  }

  .node-icon.json {
    color: var(--warning);
  }

  .node-name {
    overflow: hidden;
    flex: 1;
    min-width: 0;
    padding-left: 3px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .node-count {
    padding-right: 2px;
    color: var(--text-faint);
    font-family: var(--font-mono);
    font-size: 9px;
    font-weight: 400;
    opacity: 0.8;
  }

  .empty-tree {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 32px 16px 20px;
    color: var(--text-muted);
    text-align: center;
  }

  .empty-tree-mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 52px;
    height: 52px;
    border: 1px dashed var(--border-strong);
    border-radius: 17px;
    background: color-mix(in srgb, var(--surface) 35%, transparent);
    color: var(--text-faint);
  }

  .empty-tree p {
    margin: 0;
    font-size: 12px;
    line-height: 1.75;
  }

  .sidebar-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    height: 38px;
    padding: 0 12px 0 15px;
    border-top: 1px solid var(--border);
  }

  .local-note {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-faint);
    font-size: 10px;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }

  .footer-settings {
    display: inline-flex;
    padding: 5px;
    border-radius: 6px;
    color: var(--text-faint);
  }

  .footer-settings:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }
</style>
