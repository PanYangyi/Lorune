<script lang="ts">
  import { app } from '../state/app.svelte';
  import { chooseAndAddFolders, refreshWorkspace } from '../actions';
  import { truncateMiddle } from '../utils/text';
  import { isPathInsideRoot } from '../utils/paths';
  import type { FileNode, WorkspaceTree } from '../types';
  import Icon from './Icon.svelte';
  import BrandMark from './BrandMark.svelte';
  import ManageDialog from './ManageDialog.svelte';

  const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

  interface Row {
    node: FileNode;
    depth: number;
    expanded: boolean;
    hasChildren: boolean;
  }

  interface RootGroup {
    tree: WorkspaceTree;
    rows: Row[];
    collapsed: boolean;
  }

  type ManageMode = 'folder' | 'rename' | 'move' | 'delete';

  interface ManageState {
    mode: ManageMode;
    node?: FileNode;
    root?: string;
    parent?: string | null;
  }

  interface FileMenuState {
    node: FileNode;
    x: number;
    y: number;
  }

  let query = $state('');
  let expanded = $state<Record<string, boolean>>({});
  let collapsed = $state<Record<string, boolean>>({});
  let treeScroll = $state<HTMLElement | null>(null);
  let fileMenu = $state<FileMenuState | null>(null);
  let manage = $state<ManageState | null>(null);
  let draggingPath = $state<string | null>(null);
  const initializedRoots = new Set<string>();

  const trimmedQuery = $derived(query.trim().toLowerCase());
  const filtering = $derived(trimmedQuery.length > 0);
  const totalFiles = $derived(app.workspaces.reduce((sum, tree) => sum + tree.fileCount, 0));

  // Each folder keeps its own expansion state. A newly added, reasonably sized
  // folder opens its top-level directories once, without disturbing other roots.
  $effect(() => {
    const additions: Record<string, boolean> = {};
    let changed = false;
    for (const tree of app.workspaces) {
      if (initializedRoots.has(tree.root)) continue;
      initializedRoots.add(tree.root);
      if (tree.fileCount <= 100) {
        for (const entry of tree.entries) {
          if (entry.isDir) {
            additions[entry.path] = true;
            changed = true;
          }
        }
      }
    }
    if (changed) expanded = { ...expanded, ...additions };
  });

  const groups = $derived.by<RootGroup[]>(() => {
    const result: RootGroup[] = [];
    for (const tree of app.workspaces) {
      const rows: Row[] = [];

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
            if (filtering && !selfMatch && !descendantMatched) continue;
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

      collect(tree.entries, 0, rows);
      if (filtering && rows.length === 0) continue;
      result.push({ tree, rows, collapsed: !filtering && Boolean(collapsed[tree.root]) });
    }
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

  function toggleGroup(root: string): void {
    if (filtering) return;
    collapsed = { ...collapsed, [root]: !collapsed[root] };
  }

  function iconFor(row: Row): 'folder' | 'folder-open' | 'file-text' | 'braces' | 'file' {
    if (row.node.isDir) return row.expanded ? 'folder-open' : 'folder';
    if (row.node.kind === 'markdown') return 'file-text';
    if (row.node.kind === 'json') return 'braces';
    return 'file';
  }

  function clearFilter(): void {
    query = '';
  }

  function openRowMenu(event: MouseEvent, node: FileNode): void {
    event.preventDefault();
    event.stopPropagation();
    const x = Math.min(event.clientX, Math.max(8, window.innerWidth - 196));
    const y = Math.min(event.clientY, Math.max(8, window.innerHeight - 225));
    fileMenu = { node, x, y };
  }

  function toggleRowMenu(event: MouseEvent, node: FileNode): void {
    event.stopPropagation();
    if (fileMenu?.node.path === node.path) {
      fileMenu = null;
      return;
    }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    fileMenu = {
      node,
      x: Math.min(rect.right - 176, window.innerWidth - 196),
      y: Math.min(rect.bottom + 4, window.innerHeight - 225),
    };
  }

  function openManage(
    mode: ManageMode,
    node?: FileNode,
    root?: string,
    parent: string | null = null,
  ): void {
    fileMenu = null;
    manage = { mode, node, root: root ?? (node ? app.rootForPath(node.path)?.root : undefined), parent };
  }

  function menuAction(action: 'new-file' | 'new-folder' | 'rename' | 'move' | 'delete'): void {
    const current = fileMenu;
    if (!current) return;
    const node = current.node;
    if (action === 'new-file') {
      fileMenu = null;
      const root = app.rootForPath(node.path)?.root;
      if (root) app.openNewFileModal('markdown', root, node.path);
      return;
    }
    if (action === 'new-folder') {
      openManage('folder', undefined, app.rootForPath(node.path)?.root, node.path);
      return;
    }
    openManage(action, node);
  }

  function beganDrag(event: DragEvent, node: FileNode): void {
    fileMenu = null;
    draggingPath = node.path;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', node.path);
    }
  }

  function draggedOver(event: DragEvent, destination: string | null): void {
    if (!draggingPath) return;
    if (destination && isPathInsideRoot(draggingPath, destination)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  }

  async function droppedOn(event: DragEvent, destination: string): Promise<void> {
    if (!draggingPath) return;
    event.preventDefault();
    event.stopPropagation();
    const source = draggingPath;
    draggingPath = null;
    if (source === destination) return;
    if (isPathInsideRoot(source, destination)) {
      app.toast('info', '不能把文件夹移动到它自己里面。');
      return;
    }
    await app.movePath(source, destination);
  }
</script>

<aside class="sidebar" aria-label="工作区文件栏">
  <div class="brand-bar" data-tauri-drag-region>
    <div class="brand-lockup">
      <BrandMark size={36} />
      <span class="brand-word">lorune</span>
    </div>
    <button
      class="brand-collapse"
      type="button"
      title={`收起文件栏（${mod}B）`}
      aria-label="收起文件栏"
      onclick={() => app.toggleSidebar()}
    >
      <Icon name="sidebar" size={16} />
    </button>
  </div>

  <div class="sidebar-head">
    <span class="sidebar-title">工作区</span>
    <div class="head-actions">
      <button
        class="add-root"
        type="button"
        title="添加一个或多个本地文件夹"
        onclick={() => void chooseAndAddFolders()}
      >
        <Icon name="plus" size={13} />
        <span>添加文件夹</span>
      </button>
      <button
        class="icon-btn icon-btn-sm"
        type="button"
        title="刷新所有文件夹"
        aria-label="刷新所有文件夹"
        disabled={app.workspaces.length === 0 || app.treeLoading}
        onclick={() => void refreshWorkspace()}
      >
        <span class:spin={app.treeLoading}><Icon name="refresh" size={13} /></span>
      </button>
    </div>
  </div>

  <div class="filter-row">
    <label class="filter-box">
      <Icon name="search" size={13} />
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
        <button type="button" aria-label="清空筛选" title="清空筛选" onclick={clearFilter}>
          <Icon name="x" size={11} />
        </button>
      {/if}
    </label>
  </div>

  <div class="tree-scroll" bind:this={treeScroll}>
    {#if app.workspaces.length === 0}
      <div class="empty-tree">
        <Icon name="folder" size={26} />
        <p>添加本地文件夹，<br />在一个工作区里同时查看它们。</p>
        <button class="btn btn-secondary btn-sm" type="button" onclick={() => void chooseAndAddFolders()}>
          添加文件夹
        </button>
      </div>
    {:else if groups.length === 0}
      <div class="empty-tree">
        <Icon name="search" size={24} />
        <p>没有找到与「{query.trim()}」匹配的文件。</p>
        <button class="btn btn-ghost btn-sm" type="button" onclick={clearFilter}>清空筛选</button>
      </div>
    {:else}
      {#if filtering}
        <div class="tree-summary">筛选到 {groups.reduce((sum, group) => sum + group.rows.length, 0)} 项</div>
      {:else}
        <div class="tree-summary">{app.workspaces.length} 个文件夹 · {totalFiles} 个文件</div>
      {/if}

      <div class="root-list">
        {#each groups as group (group.tree.root)}
          <section
            class="group"
            aria-label={group.tree.name}
            ondragover={(event) => draggedOver(event, group.tree.root)}
            ondrop={(event) => void droppedOn(event, group.tree.root)}
          >
            <header class="group-head">
              <button
                class="group-toggle"
                type="button"
                aria-expanded={!group.collapsed}
                disabled={filtering}
                title={group.collapsed ? '展开文件夹' : '折叠文件夹'}
                onclick={() => toggleGroup(group.tree.root)}
              >
                <span class="group-chevron">
                  <Icon name={group.collapsed ? 'chevron-right' : 'chevron-down'} size={12} />
                </span>
                <Icon name={group.collapsed ? 'folder' : 'folder-open'} size={14} />
                <span class="group-name">{group.tree.name}</span>
              </button>
              <div class="group-actions">
                <button
                  class="root-action"
                  type="button"
                  title={`在「${group.tree.name}」中新建文件夹`}
                  aria-label={`在 ${group.tree.name} 中新建文件夹`}
                  onclick={() => openManage('folder', undefined, group.tree.root, null)}
                >
                  <Icon name="folder-plus" size={14} />
                </button>
                <button
                  class="root-action"
                  type="button"
                  title={`在「${group.tree.name}」中新建文件`}
                  aria-label={`在 ${group.tree.name} 中新建文件`}
                  onclick={() => app.openNewFileModal('markdown', group.tree.root)}
                >
                  <Icon name="plus" size={14} />
                </button>
                <button
                  class="root-action"
                  type="button"
                  title={`从工作区移除「${group.tree.name}」（不会删除硬盘上的文件）`}
                  aria-label={`从工作区移除 ${group.tree.name}`}
                  onclick={() => void app.removeWorkspace(group.tree.root)}
                >
                  <Icon name="x" size={13} />
                </button>
              </div>
            </header>
            <div class="group-path" title={group.tree.root}>{truncateMiddle(group.tree.root, 28)}</div>

            {#if !group.collapsed}
              {#if group.tree.truncated}
                <p class="truncated-note">内容较多，仅列出前 5000 项。</p>
              {/if}
              {#if group.rows.length === 0}
                <p class="empty-group">空文件夹</p>
              {:else}
                <div class="tree" role="tree" aria-label={`${group.tree.name} 中的文件`}>
                  {#each group.rows as row (row.node.path)}
                    <div class="tree-item" class:dragging={draggingPath === row.node.path} style={`--depth:${row.depth}`}>
                      <button
                        class="tree-row"
                        class:active={row.node.path === app.activeId}
                        class:dir={row.node.isDir}
                        class:unsupported={row.node.kind === 'other'}
                        type="button"
                        role="treeitem"
                        draggable="true"
                        aria-expanded={row.node.isDir ? row.expanded : undefined}
                        aria-selected={row.node.path === app.activeId}
                        title={row.node.kind === 'other' ? `${row.node.name} · 暂不支持编辑` : row.node.relativePath}
                        onclick={() => void activateRow(row)}
                        oncontextmenu={(event) => openRowMenu(event, row.node)}
                        ondragstart={(event) => beganDrag(event, row.node)}
                        ondragend={() => (draggingPath = null)}
                        ondragover={(event) => {
                          if (row.node.isDir) draggedOver(event, row.node.path);
                          else if (draggingPath) event.stopPropagation();
                        }}
                        ondrop={(event) => {
                          if (row.node.isDir) void droppedOn(event, row.node.path);
                        }}
                      >
                        <span class="chevron" class:open={row.expanded}>
                          {#if row.node.isDir && row.hasChildren}
                            <Icon name={row.expanded ? 'chevron-down' : 'chevron-right'} size={11} />
                          {/if}
                        </span>
                        <span class="node-icon">
                          <Icon name={iconFor(row)} size={14} />
                        </span>
                        <span class="node-name">{row.node.name}</span>
                      </button>
                      <button
                        class="row-more"
                        type="button"
                        title="重命名、移动或移除"
                        aria-label={`管理 ${row.node.name}`}
                        aria-haspopup="menu"
                        aria-expanded={fileMenu?.node.path === row.node.path}
                        onclick={(event) => toggleRowMenu(event, row.node)}
                      >
                        <Icon name="more-horizontal" size={15} />
                      </button>
                    </div>
                  {/each}
                </div>
              {/if}
            {/if}
          </section>
        {/each}
      </div>
    {/if}
  </div>

  <div class="sidebar-footer">
    <span class="local-note" title="所有文件直接读写本地文件夹，不上传到云端">
      <Icon name="lock" size={11} />
      <span>仅保存在本地</span>
    </span>
    <button
      class="footer-settings"
      type="button"
      title="外观与编辑偏好"
      aria-label="打开设置"
      onclick={() => app.openSettings('general')}
    >
      <Icon name="sliders" size={13} />
    </button>
  </div>
</aside>

{#if fileMenu}
  <button
    class="menu-scrim"
    type="button"
    aria-label="关闭文件菜单"
    onclick={() => (fileMenu = null)}
    oncontextmenu={(event) => {
      event.preventDefault();
      fileMenu = null;
    }}
  ></button>
  <div class="file-menu" role="menu" style={`left:${fileMenu.x}px; top:${fileMenu.y}px`}>
    {#if fileMenu.node.isDir}
      <button role="menuitem" type="button" onclick={() => menuAction('new-file')}>
        <Icon name="file-plus" size={14} />
        <span>在此新建 Markdown</span>
      </button>
      <button role="menuitem" type="button" onclick={() => menuAction('new-folder')}>
        <Icon name="folder-plus" size={14} />
        <span>在此新建文件夹</span>
      </button>
      <div class="menu-separator"></div>
    {/if}
    <button role="menuitem" type="button" onclick={() => menuAction('rename')}>
      <Icon name="pen-line" size={14} />
      <span>重命名…</span>
    </button>
    <button role="menuitem" type="button" onclick={() => menuAction('move')}>
      <Icon name="folder-input" size={14} />
      <span>移动到…</span>
    </button>
    <div class="menu-separator"></div>
    <button class="danger" role="menuitem" type="button" onclick={() => menuAction('delete')}>
      <Icon name="trash" size={14} />
      <span>移入废纸篓…</span>
    </button>
  </div>
{/if}

{#if manage}
  <ManageDialog
    mode={manage.mode}
    node={manage.node}
    root={manage.root}
    parent={manage.parent}
    onClose={() => (manage = null)}
    onDone={() => (manage = null)}
  />
{/if}

<style>
  .sidebar {
    display: flex;
    flex-direction: column;
    width: var(--sidebar-w);
    min-width: var(--sidebar-w);
    height: 100%;
    overflow: hidden;
    border-right: 1px solid var(--border);
    background: var(--sidebar-bg);
    user-select: none;
  }

  .brand-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    gap: 8px;
    padding: calc(14px + var(--titlebar-safe-top, 0px)) 8px 8px 15px;
  }

  .brand-lockup {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    gap: 9px;
    color: var(--text-strong);
  }

  .brand-word {
    color: var(--text-strong);
    font-size: 24px;
    font-weight: 650;
    letter-spacing: 0.01em;
    line-height: 1;
    white-space: nowrap;
  }

  .brand-collapse {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: 5px;
    color: var(--text-faint);
    transition:
      background-color 0.12s ease,
      color 0.12s ease;
  }

  .brand-collapse:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .sidebar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 10px 9px 16px;
  }

  .sidebar-title {
    color: var(--text-strong);
    font-size: 12px;
    font-weight: 650;
    letter-spacing: 0.02em;
  }

  .head-actions {
    display: flex;
    align-items: center;
    gap: 1px;
  }

  .add-root {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 25px;
    padding: 0 6px;
    border-radius: 5px;
    color: var(--text-muted);
    font-size: 11px;
    white-space: nowrap;
    transition:
      background-color 0.12s ease,
      color 0.12s ease;
  }

  .add-root:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .filter-row {
    padding: 0 12px 9px;
  }

  .filter-box {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 29px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: var(--surface-hover);
    color: var(--text-faint);
    transition:
      background-color 0.12s ease,
      border-color 0.12s ease;
  }

  .filter-box:focus-within {
    border-color: var(--border-strong);
    background: var(--bg);
  }

  .filter-box input {
    flex: 1;
    width: 100%;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--text);
    font-size: 11.5px;
  }

  .filter-box input::placeholder {
    color: var(--text-faint);
  }

  .filter-box input::-webkit-search-cancel-button {
    display: none;
  }

  .filter-box button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: 3px;
    color: var(--text-faint);
  }

  .filter-box button:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .tree-scroll {
    flex: 1;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    padding: 3px 6px 16px;
  }

  .tree-summary {
    padding: 2px 10px 7px;
    color: var(--text-faint);
    font-size: 10.5px;
    line-height: 1.4;
  }

  .group + .group {
    margin-top: 9px;
  }

  .group-head {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0 2px 0 5px;
    border-radius: 5px;
  }

  .group-head:hover {
    background: color-mix(in srgb, var(--surface-hover) 55%, transparent);
  }

  .group-toggle {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 4px;
    min-width: 0;
    height: 27px;
    padding: 0 2px 0 0;
    color: var(--text-strong);
    font-size: 12px;
    font-weight: 650;
    text-align: left;
  }

  .group-toggle:disabled {
    cursor: default;
    opacity: 1;
  }

  .group-chevron {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 12px;
    flex: none;
    color: var(--text-faint);
  }

  .group-toggle > :global(svg) {
    color: var(--text-muted);
    flex: none;
  }

  .group-name {
    overflow: hidden;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .group-actions {
    display: flex;
    align-items: center;
    flex: none;
    gap: 1px;
    opacity: 0;
    transition: opacity 0.12s ease;
  }

  .group-head:hover .group-actions,
  .group-actions:focus-within {
    opacity: 1;
  }

  .root-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 21px;
    height: 21px;
    border-radius: 4px;
    color: var(--text-faint);
  }

  .root-action:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .group-path {
    overflow: hidden;
    margin: 0 8px 3px 22px;
    color: var(--text-faint);
    font-size: 10px;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tree {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .tree-item {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 0;
  }

  .tree-item.dragging {
    opacity: 0.42;
  }

  .tree-row {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 4px;
    width: 100%;
    min-width: 0;
    height: 25px;
    padding: 0 7px 0 calc(6px + var(--depth, 0) * 13px);
    padding-right: 27px;
    border-radius: 5px;
    color: var(--text);
    font-size: 12px;
    text-align: left;
    transition:
      background-color 0.1s ease,
      color 0.1s ease;
  }

  .tree-row:focus-visible {
    outline: 1px solid var(--focus-ring);
    outline-offset: -1px;
  }

  .row-more {
    position: absolute;
    top: 50%;
    right: 2px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 21px;
    height: 21px;
    border-radius: 4px;
    color: var(--text-faint);
    opacity: 0;
    transform: translateY(-50%);
    transition:
      opacity 0.1s ease,
      background-color 0.1s ease,
      color 0.1s ease;
  }

  .tree-item:hover .row-more,
  .tree-item:focus-within .row-more,
  .row-more[aria-expanded='true'] {
    opacity: 1;
  }

  .row-more:hover,
  .row-more[aria-expanded='true'] {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  .tree-row:hover {
    background: var(--surface-hover);
  }

  .tree-row.active {
    background: color-mix(in srgb, var(--text) 8%, transparent);
    color: var(--text-strong);
    font-weight: 560;
  }

  .tree-row.unsupported {
    opacity: 0.5;
  }

  .chevron {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 11px;
    flex: none;
    color: var(--text-faint);
  }

  .node-icon {
    display: inline-flex;
    align-items: center;
    flex: none;
    color: var(--text-faint);
  }

  .tree-row.active .node-icon,
  .tree-row.dir .node-icon {
    color: var(--text-muted);
  }

  .node-name {
    overflow: hidden;
    flex: 1;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .truncated-note,
  .empty-group {
    margin: 4px 8px 6px 22px;
    color: var(--text-faint);
    font-size: 10.5px;
    line-height: 1.45;
  }

  .empty-group {
    font-style: italic;
  }

  .empty-tree {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 46px 22px 30px;
    color: var(--text-faint);
    font-size: 12px;
    line-height: 1.7;
    text-align: center;
  }

  .empty-tree p {
    margin: 0;
  }

  .sidebar-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: none;
    height: 33px;
    padding: 0 11px 0 15px;
    border-top: 1px solid var(--border);
    color: var(--text-faint);
    font-size: 10.5px;
  }

  .local-note {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .footer-settings {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 4px;
    color: var(--text-faint);
  }

  .footer-settings:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .menu-scrim {
    position: fixed;
    inset: 0;
    z-index: 80;
    width: 100%;
    height: 100%;
    cursor: default;
  }

  .file-menu {
    position: fixed;
    z-index: 81;
    display: flex;
    flex-direction: column;
    gap: 1px;
    width: 178px;
    padding: 5px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface-raised);
    box-shadow: var(--shadow-pop);
  }

  .file-menu button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 29px;
    padding: 0 8px;
    border-radius: 5px;
    color: var(--text);
    font-size: 12px;
    text-align: left;
  }

  .file-menu button:hover,
  .file-menu button:focus-visible {
    background: var(--surface-hover);
    color: var(--text-strong);
    outline: none;
  }

  .file-menu button.danger {
    color: var(--danger);
  }

  .file-menu button.danger:hover,
  .file-menu button.danger:focus-visible {
    background: var(--danger-soft);
    color: var(--danger);
  }

  .menu-separator {
    height: 1px;
    margin: 4px 3px;
    background: var(--border);
  }
</style>
