import {
  createFolder,
  createTextFile,
  errorMessage,
  getFileSnapshot,
  listWorkspaces,
  moveEntry,
  openWorkspace as openWorkspaceApi,
  parseApiError,
  readTextFile,
  removeWorkspace as removeWorkspaceApi,
  renameEntry,
  restoreTextFile,
  saveTextFile,
  trashEntry,
} from '../api';
import {
  AI_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_DEFAULT,
  clampAiWidth,
  clampSidebarWidth,
  loadPreferences,
  persistPreferences,
  readWorkspacePaths,
  rememberWorkspacePaths,
} from '../preferences';
import type {
  ApiErrorShape,
  ConflictState,
  DocTab,
  FileDocument,
  FileMeta,
  FileNode,
  FileSnapshot,
  Preferences,
  SaveOutcome,
  Toast,
  WorkspaceTree,
} from '../types';
import { editorRegistry } from '../editor/registry';
import {
  fileNameOf,
  findContainingRoot,
  findFileNodeByPath,
  isPathInsideRoot,
  kindOfFileName,
  parentPathOf,
  sameFilePath,
} from '../utils/paths';

/**
 * All workspace/document state lives in this one reactive object.
 * Files are the source of truth; the buffer is only authoritative while dirty.
 */
export class AppState {
  preferences = $state<Preferences>(loadPreferences());
  workspaces = $state<WorkspaceTree[]>([]);
  docs = $state<DocTab[]>([]);
  activeId = $state<string | null>(null);
  viewMode = $state<'write' | 'read'>('read');
  focusMode = $state(false);
  settingsOpen = $state(false);
  settingsTab = $state<'general' | 'ai'>('general');
  newFileOpen = $state(false);
  newFileKind = $state<'markdown' | 'json' | 'text'>('markdown');
  newFileRoot = $state<string | null>(null);
  newFileParent = $state<string | null>(null);
  conflictDocId = $state<string | null>(null);
  toasts = $state<Toast[]>([]);
  treeLoading = $state(false);
  loadingWorkspace = $state(false);

  private saveTimers = new Map<string, number>();
  private saveQueues = new Map<string, Promise<void>>();
  private openingPaths = new Set<string>();
  private toastSeq = 0;
  private toastTimers = new Map<number, number>();
  private refreshPromise: Promise<void> | null = null;
  private refreshNeeded = false;
  private treeRefreshTimer: number | null = null;

  get activeDoc(): DocTab | null {
    return this.docs.find((doc) => doc.id === this.activeId) ?? null;
  }

  get unsavedCount(): number {
    return this.docs.filter((doc) => doc.dirty || doc.saving || doc.conflict).length;
  }

  get hasUnsavedWork(): boolean {
    return this.docs.some((doc) => doc.dirty || doc.saving || doc.conflict);
  }

  findDoc(id: string): DocTab | undefined {
    return this.docs.find((doc) => doc.id === id);
  }

  toast(tone: Toast['tone'], message: string, duration = 4400): void {
    const id = ++this.toastSeq;
    this.toasts.push({ id, tone, message });
    const timer = window.setTimeout(() => {
      this.toasts = this.toasts.filter((item) => item.id !== id);
      this.toastTimers.delete(id);
    }, duration);
    this.toastTimers.set(id, timer);
  }

  dismissToast(id: number): void {
    const timer = this.toastTimers.get(id);
    if (timer) window.clearTimeout(timer);
    this.toastTimers.delete(id);
    this.toasts = this.toasts.filter((item) => item.id !== id);
  }

  updatePreferences(patch: Partial<Preferences>): void {
    this.preferences = { ...this.preferences, ...patch };
    persistPreferences(this.preferences);
    if (!this.preferences.autoSave) this.clearAllSaveTimers();
  }

  toggleSidebar(): void {
    this.updatePreferences({ sidebarOpen: !this.preferences.sidebarOpen });
  }

  toggleAiPanel(): void {
    this.updatePreferences({ aiOpen: !this.preferences.aiOpen });
  }

  setSidebarWidth(width: number): void {
    const next = clampSidebarWidth(width);
    if (next === this.preferences.sidebarWidth) return;
    this.updatePreferences({ sidebarWidth: next });
  }

  setAiWidth(width: number): void {
    const next = clampAiWidth(width);
    if (next === this.preferences.aiWidth) return;
    this.updatePreferences({ aiWidth: next });
  }

  resetSidebarWidth(): void {
    this.setSidebarWidth(SIDEBAR_WIDTH_DEFAULT);
  }

  resetAiWidth(): void {
    this.setAiWidth(AI_WIDTH_DEFAULT);
  }

  toggleFocus(): void {
    if (!this.activeDoc) return;
    this.focusMode = !this.focusMode;
    if (this.focusMode && this.viewMode === 'read') {
      // Focus mode works in both modes; this branch is intentionally only a no-op guard.
    }
  }

  openSettings(tab: 'general' | 'ai' = 'general'): void {
    this.settingsTab = tab;
    this.settingsOpen = true;
  }

  closeSettings(): void {
    this.settingsOpen = false;
  }

  /** The deepest workspace root containing a path (nested roots are allowed). */
  rootForPath(path: string): WorkspaceTree | null {
    return findContainingRoot(path, this.workspaces);
  }

  private rememberWorkspaces(): void {
    rememberWorkspacePaths(this.workspaces.map((tree) => tree.root));
  }

  private newFileTarget(root?: string | null): string | null {
    if (root && this.workspaces.some((tree) => tree.root === root)) return root;
    const activeRoot = this.activeDoc ? this.rootForPath(this.activeDoc.path)?.root : null;
    return activeRoot ?? this.workspaces[0]?.root ?? null;
  }

  openNewFileModal(
    kind: 'markdown' | 'json' | 'text' = 'markdown',
    root?: string,
    parent: string | null = null,
  ): void {
    if (this.workspaces.length === 0) return;
    const target = this.newFileTarget(root);
    this.newFileKind = kind;
    this.newFileRoot = target;
    this.newFileParent = target && parent && isPathInsideRoot(parent, target) ? parent : null;
    this.newFileOpen = true;
  }

  closeNewFileModal(): void {
    this.newFileOpen = false;
    this.newFileRoot = null;
    this.newFileParent = null;
  }

  /** Shows a blocking conflict dialog for a document and hides lesser modals. */
  openConflict(id: string): void {
    this.settingsOpen = false;
    this.newFileOpen = false;
    this.conflictDocId = id;
  }

  dismissConflict(): void {
    this.conflictDocId = null;
  }

  async openLastWorkspace(): Promise<void> {
    const paths = readWorkspacePaths();
    if (paths.length === 0) return;
    this.loadingWorkspace = true;
    try {
      const restored: WorkspaceTree[] = [];
      for (const path of paths) {
        try {
          const tree = await openWorkspaceApi(path);
          if (!restored.some((item) => item.root === tree.root)) restored.push(tree);
        } catch {
          // A moved or deleted folder must not hide the other workspaces.
        }
      }
      this.workspaces = restored;
      this.rememberWorkspaces();
    } catch (error) {
      this.toast('error', errorMessage(error));
    } finally {
      this.loadingWorkspace = false;
    }
  }

  /** Adds one folder without closing documents or resetting the active root. */
  async addWorkspaceAt(path: string): Promise<boolean> {
    return (await this.addWorkspacePaths([path])) > 0;
  }

  async addWorkspacePaths(paths: string[]): Promise<number> {
    if (paths.length === 0) return 0;
    this.loadingWorkspace = true;
    let added = 0;
    try {
      for (const path of paths) {
        try {
          const tree = await openWorkspaceApi(path);
          const index = this.workspaces.findIndex((item) => item.root === tree.root);
          if (index >= 0) this.workspaces[index] = tree;
          else this.workspaces.push(tree);
          added += 1;
        } catch (error) {
          this.toast('error', errorMessage(error));
        }
      }
      this.rememberWorkspaces();
      return added;
    } catch (error) {
      this.toast('error', errorMessage(error));
      return added;
    } finally {
      this.loadingWorkspace = false;
    }
  }

  async removeWorkspace(root: string): Promise<boolean> {
    const tree = this.workspaces.find((item) => item.root === root);
    if (!tree) return false;
    if (this.docs.some((doc) => isPathInsideRoot(doc.path, root))) {
      this.toast('info', '请先关闭这个文件夹里打开的文档，再从工作区移除。');
      return false;
    }
    try {
      await removeWorkspaceApi(root);
      this.workspaces = this.workspaces.filter((item) => item.root !== root);
      this.rememberWorkspaces();
      if (this.newFileRoot === root) this.newFileRoot = this.newFileTarget();
      this.toast('success', `已从工作区移除「${tree.name}」`);
      return true;
    } catch (error) {
      this.toast('error', errorMessage(error));
      return false;
    }
  }

  async refreshTree(): Promise<void> {
    if (this.workspaces.length === 0) return;
    if (this.refreshPromise) {
      this.refreshNeeded = true;
      return this.refreshPromise;
    }
    this.refreshPromise = (async () => {
      do {
        this.refreshNeeded = false;
        this.treeLoading = true;
        try {
          const trees = await listWorkspaces();
          if (this.workspaces.length === 0) break;
          this.workspaces = trees;
          this.rememberWorkspaces();
          const target = this.newFileTarget(this.newFileRoot);
          this.newFileRoot = target;
          if (this.newFileParent && !isPathInsideRoot(this.newFileParent, target ?? '')) {
            this.newFileParent = null;
          }
          if (
            this.newFileParent &&
            !trees.some((tree) => isPathInsideRoot(this.newFileParent ?? '', tree.root))
          ) {
            this.newFileParent = null;
          }
        } catch (error) {
          this.toast('error', errorMessage(error));
        } finally {
          this.treeLoading = false;
        }
      } while (this.refreshNeeded && this.workspaces.length > 0);
    })().finally(() => {
      this.refreshPromise = null;
      this.treeLoading = false;
    });
    return this.refreshPromise;
  }

  /** Coalesces bursts of file-watcher notifications into one tree refresh. */
  scheduleRefresh(delay = 90): void {
    if (this.treeRefreshTimer !== null) window.clearTimeout(this.treeRefreshTimer);
    this.treeRefreshTimer = window.setTimeout(() => {
      this.treeRefreshTimer = null;
      void this.refreshTree().then(() => this.checkExternalActive());
    }, delay);
  }

  /**
   * Open a file handed to us by the OS: a file-association launch argument or
   * a second-instance request forwarded by the single-instance plugin. If the
   * file is outside the open folders, its parent folder is added as a
   * workspace so reads/writes stay inside the existing path fence.
   */
  async openPathFromOs(rawPath: string): Promise<boolean> {
    const target = rawPath.trim();
    if (!target) return false;
    const opened = this.docs.find((doc) => sameFilePath(doc.path, target));
    if (opened) {
      this.activateDoc(opened.id);
      return true;
    }
    let node = findFileNodeByPath(this.workspaces.flatMap((tree) => tree.entries), target);
    if (!node) {
      const parent = parentPathOf(target);
      if (!parent) {
        this.toast('error', `无法定位「${fileNameOf(target)}」所在的文件夹。`);
        return false;
      }
      const added = await this.addWorkspacePaths([parent]);
      if (added === 0) return false;
      node = findFileNodeByPath(this.workspaces.flatMap((tree) => tree.entries), target);
    }
    if (!node || node.isDir) {
      this.toast('error', `无法在工作区中打开「${fileNameOf(target)}」。`);
      return false;
    }
    await this.openFile(node);
    return this.activeId === node.path;
  }

  async openFile(node: FileNode): Promise<void> {
    if (node.isDir) return;
    if (node.kind === 'other') {
      this.toast('info', `「${node.name}」不是可编辑的 Markdown、JSON 或文本文件。`);
      return;
    }
    const existing = this.docs.find((doc) => doc.path === node.path);
    if (existing) {
      this.activateDoc(existing.id);
      return;
    }
    if (this.openingPaths.has(node.path)) return;
    this.openingPaths.add(node.path);
    try {
      const disk = await readTextFile(node.path);
      // The folder may have been removed from the workspace while the read was in flight.
      const workspace = this.rootForPath(disk.path);
      if (!workspace) return;
      if (this.docs.some((doc) => doc.path === disk.path)) {
        const duplicate = this.docs.find((doc) => doc.path === disk.path);
        if (duplicate) this.activateDoc(duplicate.id);
        return;
      }
      const tab: DocTab = {
        id: disk.path,
        path: disk.path,
        root: workspace.root,
        name: disk.name,
        relativePath: disk.relativePath,
        kind: disk.kind,
        content: disk.content,
        savedContent: disk.content,
        revision: disk.revision,
        size: disk.size,
        modifiedMs: disk.modifiedMs,
        dirty: false,
        saving: false,
        savedAt: null,
        saveError: null,
        conflict: null,
      };
      this.docs.push(tab);
      this.activeId = tab.id;
      // Existing Markdown documents open as readable pages first; writing is one click away.
      this.viewMode = tab.kind === 'markdown' ? 'read' : 'write';
    } catch (error) {
      this.toast('error', errorMessage(error));
    } finally {
      this.openingPaths.delete(node.path);
    }
  }

  activateDoc(id: string): void {
    const doc = this.findDoc(id);
    if (!doc) return;
    this.activeId = id;
    this.viewMode = doc.kind === 'markdown' ? 'read' : 'write';
    void this.checkExternalActive();
  }

  closeConflictDialogFor(id: string): void {
    if (this.conflictDocId === id) this.conflictDocId = null;
  }

  /** Close a tab only after its buffer is safely on disk. */
  async requestCloseDoc(id: string): Promise<void> {
    const doc = this.findDoc(id);
    if (!doc) return;
    if (doc.conflict) {
      this.activeId = id;
      this.openConflict(id);
      return;
    }
    this.clearSaveTimer(id);
    if (doc.dirty) await this.saveDoc(id, true);
    const latest = this.findDoc(id);
    if (!latest) return;
    if (latest.dirty || latest.saving || latest.conflict) {
      if (latest.conflict) this.openConflict(id);
      return;
    }
    this.removeDoc(id);
  }

  /** Used only after explicit user confirmation for a conflict/missing file. */
  forceCloseDoc(id: string): void {
    this.removeDoc(id);
  }

  private removeDoc(id: string): void {
    const index = this.docs.findIndex((doc) => doc.id === id);
    if (index < 0) return;
    this.clearSaveTimer(id);
    this.docs.splice(index, 1);
    if (this.conflictDocId === id) this.conflictDocId = null;
    if (this.activeId === id) {
      const next = this.docs[Math.min(index, this.docs.length - 1)] ?? null;
      this.activeId = next?.id ?? null;
      this.viewMode = next?.kind === 'markdown' ? 'read' : 'write';
      if (!next) this.focusMode = false;
      if (next) void this.checkExternalActive();
    }
  }

  setViewMode(mode: 'write' | 'read'): void {
    const doc = this.activeDoc;
    if (!doc || doc.kind !== 'markdown') {
      this.viewMode = 'write';
      return;
    }
    this.viewMode = mode;
  }

  updateDocContent(id: string, content: string): void {
    const doc = this.findDoc(id);
    if (!doc) return;
    if (doc.content === content) return;
    doc.content = content;
    doc.dirty = content !== doc.savedContent;
    if (doc.saveError) doc.saveError = null;
    if (doc.dirty && !doc.conflict && this.preferences.autoSave) this.scheduleSave(id);
  }

  /**
   * Replaces an entire buffer for an explicit user action such as accepting an
   * AI proposal or formatting. CodeMirror keeps this as one undoable change.
   */
  replaceDocumentContent(id: string, content: string): boolean {
    const doc = this.findDoc(id);
    if (!doc) return false;
    if (doc.conflict) {
      this.openConflict(id);
      return false;
    }
    if (doc.content === content) return true;
    const replaced = editorRegistry.replaceContent(id, content, true);
    if (!replaced || this.findDoc(id)?.content !== content) {
      this.updateDocContent(id, content);
    }
    return true;
  }

  private clearSaveTimer(id: string): void {
    const timer = this.saveTimers.get(id);
    if (timer) window.clearTimeout(timer);
    this.saveTimers.delete(id);
  }

  private clearAllSaveTimers(): void {
    for (const timer of this.saveTimers.values()) window.clearTimeout(timer);
    this.saveTimers.clear();
  }

  private scheduleSave(id: string): void {
    const doc = this.findDoc(id);
    if (!doc || !doc.dirty || doc.conflict) return;
    this.clearSaveTimer(id);
    const timer = window.setTimeout(() => {
      this.saveTimers.delete(id);
      void this.saveDoc(id, false);
    }, 800);
    this.saveTimers.set(id, timer);
  }

  /** Saves a dirty buffer, waiting for any in-flight save and retrying if it changed. */
  async saveDoc(id: string, manual = false): Promise<void> {
    if (manual) this.clearSaveTimer(id);
    let guard = 0;
    while (guard++ < 8) {
      const doc = this.findDoc(id);
      if (!doc) return;
      if (doc.conflict) {
        if (manual) this.openConflict(id);
        return;
      }
      if (!doc.dirty && !doc.saving) return;
      const inFlight = this.saveQueues.get(id);
      if (inFlight) {
        await inFlight;
        continue;
      }
      const task = this.performSave(id);
      this.saveQueues.set(id, task);
      await task;
      this.saveQueues.delete(id);
      const afterTask = this.findDoc(id);
      if (afterTask?.saveError || afterTask?.conflict) return;
    }
    const after = this.findDoc(id);
    if (after && after.dirty && !after.conflict) {
      if (this.preferences.autoSave) this.scheduleSave(id);
    }
  }

  private async performSave(id: string): Promise<void> {
    const doc = this.findDoc(id);
    if (!doc || doc.conflict || (!doc.dirty && !doc.saving)) return;
    if (!doc.dirty) return;
    doc.saving = true;
    doc.saveError = null;
    const sendingContent = doc.content;
    const expected = doc.revision;
    try {
      const outcome: SaveOutcome = await saveTextFile(doc.path, sendingContent, expected);
      const current = this.findDoc(id);
      if (!current) return;
      current.saving = false;
      if (!outcome.saved) {
        current.conflict = {
          kind: 'changed',
          diskRevision: outcome.conflictRevision ?? null,
          diskModifiedMs: null,
          detectedAt: Date.now(),
        };
        this.openConflict(id);
        return;
      }
      current.revision = outcome.revision ?? expected;
      current.modifiedMs = outcome.modifiedMs ?? current.modifiedMs;
      current.size = new TextEncoder().encode(sendingContent).length;
      current.savedContent = sendingContent;
      current.savedAt = Date.now();
      current.dirty = current.content !== current.savedContent;
      current.saveError = null;
    } catch (error) {
      const current = this.findDoc(id);
      if (!current) return;
      current.saving = false;
      const parsed: ApiErrorShape = parseApiError(error);
      if (parsed.code === 'FILE_NOT_FOUND') {
        current.conflict = {
          kind: 'missing',
          diskRevision: null,
          diskModifiedMs: null,
          detectedAt: Date.now(),
        };
        this.openConflict(id);
      } else {
        current.saveError = parsed.message;
      }
    }
  }

  async saveActive(manual = true): Promise<void> {
    const doc = this.activeDoc;
    if (!doc) {
      if (manual) this.toast('info', '当前没有打开的文档。');
      return;
    }
    if (doc.conflict) {
      this.openConflict(doc.id);
      return;
    }
    await this.saveDoc(doc.id, manual);
    const after = this.findDoc(doc.id);
    if (manual && after?.saveError) {
      this.toast('error', `保存失败：${after.saveError}`);
      return;
    }
    if (manual && after && !after.dirty && !after.conflict) {
      this.toast('success', '已保存到本地文件');
    }
  }

  /** Save every dirty document before switching folder or quitting. */
  async ensureAllSaved(): Promise<boolean> {
    for (const doc of [...this.docs]) {
      if (doc.conflict) return false;
      if (doc.dirty) await this.saveDoc(doc.id, true);
    }
    return !this.hasUnsavedWork;
  }

  /**
   * Poll the active document for on-disk changes. Clean documents reload
   * automatically; dirty documents enter an explicit conflict flow.
   */
  async checkExternalActive(): Promise<void> {
    const doc = this.activeDoc;
    if (!doc || doc.saving) return;
    const id = doc.id;
    const baseRevision = doc.revision;
    let snapshot: FileSnapshot;
    try {
      snapshot = await getFileSnapshot(doc.path);
    } catch {
      return;
    }
    const current = this.findDoc(id);
    if (!current || current.saving || current.conflict) return;
    if (current.revision !== baseRevision) return;
    if (!snapshot.exists) {
      current.conflict = {
        kind: 'missing',
        diskRevision: null,
        diskModifiedMs: null,
        detectedAt: Date.now(),
      };
      this.openConflict(id);
      return;
    }
    if (snapshot.revision === current.revision) return;
    if (current.dirty) {
      current.conflict = {
        kind: 'changed',
        diskRevision: snapshot.revision ?? null,
        diskModifiedMs: snapshot.modifiedMs ?? null,
        detectedAt: Date.now(),
      };
      this.openConflict(id);
      return;
    }
    if (current.dirty || current.revision !== baseRevision) return;
    try {
      const disk = await readTextFile(current.path);
      const latest = this.findDoc(id);
      if (!latest || latest.dirty || latest.conflict) return;
      if (latest.revision !== baseRevision) return;
      this.applyDiskDocument(latest, disk);
      this.toast('info', `已载入磁盘上的新版本：${disk.name}`);
    } catch (error) {
      const parsed = parseApiError(error);
      if (parsed.code === 'FILE_NOT_FOUND') {
        const latest = this.findDoc(id);
        if (latest && !latest.conflict) {
          latest.conflict = {
            kind: 'missing',
            diskRevision: null,
            diskModifiedMs: null,
            detectedAt: Date.now(),
          };
          this.openConflict(id);
        }
      }
      // Other transient read errors are retried on the next poll.
    }
  }

  private applyDiskDocument(doc: DocTab, disk: FileDocument): void {
    doc.name = disk.name;
    doc.relativePath = disk.relativePath;
    doc.kind = disk.kind;
    doc.content = disk.content;
    doc.savedContent = disk.content;
    doc.revision = disk.revision;
    doc.size = disk.size;
    doc.modifiedMs = disk.modifiedMs;
    doc.dirty = false;
    doc.saveError = null;
    doc.conflict = null;
    doc.savedAt = null;
    const replaced = editorRegistry.replaceContent(doc.id, disk.content);
    if (replaced) {
      // Programmatic replace is not a user edit; restore clean state afterward.
      queueMicrotask(() => {
        const latest = this.findDoc(doc.id);
        if (latest && latest.content === latest.savedContent) latest.dirty = false;
      });
    }
  }

  async reloadDiskVersion(id: string): Promise<void> {
    const doc = this.findDoc(id);
    if (!doc) return;
    try {
      const disk = await readTextFile(doc.path);
      this.applyDiskDocument(doc, disk);
      this.closeConflictDialogFor(id);
      this.toast('info', '已重新载入磁盘版本');
    } catch (error) {
      const parsed = parseApiError(error);
      if (parsed.code === 'FILE_NOT_FOUND') {
        doc.conflict = {
          kind: 'missing',
          diskRevision: null,
          diskModifiedMs: null,
          detectedAt: Date.now(),
        };
      }
      this.toast('error', parsed.message);
    }
  }

  async keepLocalVersion(id: string): Promise<void> {
    const doc = this.findDoc(id);
    if (!doc || !doc.conflict) return;
    const conflict: ConflictState = { ...doc.conflict };
    const contentToKeep = doc.content;
    try {
      const outcome =
        conflict.kind === 'missing'
          ? await restoreTextFile(doc.path, contentToKeep)
          : await saveTextFile(
              doc.path,
              contentToKeep,
              conflict.diskRevision ?? doc.revision,
            );
      if (!outcome.saved) {
        const latest = this.findDoc(id);
        if (latest) {
          latest.conflict = {
            kind: 'changed',
            diskRevision: outcome.conflictRevision ?? null,
            diskModifiedMs: null,
            detectedAt: Date.now(),
          };
        }
        this.toast('error', '保存时文件又发生了变化，请再确认一次。');
        return;
      }
      const latest = this.findDoc(id);
      if (!latest) return;
      latest.savedContent = contentToKeep;
      latest.revision = outcome.revision ?? latest.revision;
      latest.modifiedMs = outcome.modifiedMs ?? latest.modifiedMs;
      latest.size = new TextEncoder().encode(contentToKeep).length;
      latest.dirty = latest.content !== latest.savedContent;
      latest.savedAt = Date.now();
      latest.saveError = null;
      latest.conflict = null;
      this.closeConflictDialogFor(id);
      this.toast('success', '已保留你的内容并写入磁盘');
    } catch (error) {
      this.toast('error', errorMessage(error));
    }
  }

  async createFile(
    name: string,
    kind: 'markdown' | 'json' | 'text',
    root?: string,
    parent?: string | null,
  ): Promise<boolean> {
    const targetRoot = this.newFileTarget(root ?? this.newFileRoot);
    if (!targetRoot) return false;
    try {
      const targetParent =
        parent === undefined
          ? root === undefined
            ? this.newFileParent
            : null
          : parent;
      const node = await createTextFile(targetRoot, name, kind, targetParent);
      await this.refreshTree();
      await this.openFile(node);
      // A brand-new file opens in the editor so it can be filled in right away.
      if (kind === 'markdown' && this.activeDoc?.id === node.path) this.viewMode = 'write';
      return true;
    } catch (error) {
      this.toast('error', errorMessage(error));
      return false;
    }
  }

  async createFolderAt(
    root: string,
    parent: string | null,
    name: string,
  ): Promise<boolean> {
    try {
      await createFolder(root, parent, name);
      await this.refreshTree();
      this.toast('success', `已创建文件夹「${name}」`);
      return true;
    } catch (error) {
      this.toast('error', errorMessage(error));
      return false;
    }
  }

  private docsUnder(path: string): DocTab[] {
    return this.docs.filter((doc) => isPathInsideRoot(doc.path, path));
  }

  private async flushDocsBeforePathChange(path: string): Promise<boolean> {
    const affected = this.docsUnder(path);
    for (const doc of affected) {
      if (doc.conflict) {
        this.activateDoc(doc.id);
        this.openConflict(doc.id);
        this.toast('info', '这个位置有冲突中的文档，请先处理后再操作。');
        return false;
      }
      if (doc.dirty || doc.saving) await this.saveDoc(doc.id, true);
      const latest = this.findDoc(doc.id);
      if (!latest || latest.dirty || latest.saving || latest.conflict) {
        this.toast('info', '这个位置有尚未保存的文档，请先处理后再操作。');
        return false;
      }
    }
    return true;
  }

  /** Rewrites the identity of already-open tabs after a rename or move. */
  private rebaseOpenDocuments(oldPath: string, newPath: string): void {
    const oldKey = oldPath.replace(/\\/g, '/').replace(/\/+$/, '');
    const newKey = newPath.replace(/\\/g, '/').replace(/\/+$/, '');
    const useBackslash = oldPath.includes('\\');
    for (const doc of this.docs) {
      const docKey = doc.path.replace(/\\/g, '/');
      if (docKey !== oldKey && !docKey.startsWith(`${oldKey}/`)) continue;
      const nextKeyRaw = `${newKey}${docKey.slice(oldKey.length)}`;
      const nextPath = useBackslash ? nextKeyRaw.replace(/\//g, '\\') : nextKeyRaw;
      const previousId = doc.id;
      doc.path = nextPath;
      doc.id = nextPath;
      doc.name = fileNameOf(nextPath);
      const nextKind = kindOfFileName(doc.name);
      if (nextKind !== 'other') doc.kind = nextKind;
      const workspace = this.rootForPath(nextPath);
      if (workspace) {
        doc.root = workspace.root;
        doc.relativePath = nextPath
          .slice(workspace.root.length)
          .replace(/^[\\/]+/, '')
          .replace(/\\/g, '/');
      }
      if (this.activeId === previousId) this.activeId = nextPath;
      if (this.conflictDocId === previousId) this.conflictDocId = nextPath;
    }
  }

  async renamePath(path: string, newName: string): Promise<boolean> {
    if (!(await this.flushDocsBeforePathChange(path))) return false;
    try {
      const nextPath = await renameEntry(path, newName);
      await this.refreshTree();
      this.rebaseOpenDocuments(path, nextPath);
      this.toast('success', `已重命名为「${fileNameOf(nextPath)}」`);
      return true;
    } catch (error) {
      this.toast('error', errorMessage(error));
      return false;
    }
  }

  async movePath(path: string, destination: string): Promise<boolean> {
    if (!(await this.flushDocsBeforePathChange(path))) return false;
    try {
      const nextPath = await moveEntry(path, destination);
      await this.refreshTree();
      this.rebaseOpenDocuments(path, nextPath);
      this.toast('success', `已移动到「${fileNameOf(destination)}」`);
      return true;
    } catch (error) {
      this.toast('error', errorMessage(error));
      return false;
    }
  }

  async trashPath(path: string): Promise<boolean> {
    const affected = this.docsUnder(path);
    if (affected.some((doc) => doc.dirty || doc.saving || doc.conflict)) {
      this.toast('info', '这个位置有未保存或冲突中的文档，请先处理后再移入废纸篓。');
      return false;
    }
    const ids = affected.map((doc) => doc.id);
    try {
      await trashEntry(path);
      for (const id of ids) this.removeDoc(id);
      await this.refreshTree();
      this.toast('success', `「${fileNameOf(path)}」已移入废纸篓`);
      return true;
    } catch (error) {
      this.toast('error', errorMessage(error));
      return false;
    }
  }

  // Kept for utility callers that only need a clean buffer accepted from disk.
  acceptExternalDocument(doc: DocTab, disk: FileDocument): void {
    this.applyDiskDocument(doc, disk);
  }
}

export const app = new AppState();
