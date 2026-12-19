import { chooseWorkspaceFolder, errorMessage, openExternalUrl } from './api';
import { formatJson, formatMarkdown } from './format';
import { app } from './state/app.svelte';

export async function chooseAndOpenFolder(): Promise<void> {
  if (app.loadingWorkspace) return;
  if (app.hasUnsavedWork) {
    const saved = await app.ensureAllSaved();
    if (!saved) {
      app.toast('error', '还有未保存或存在冲突的文件，请先处理后切换文件夹。');
      return;
    }
  }
  try {
    const path = await chooseWorkspaceFolder();
    if (!path) return;
    await app.openWorkspaceAt(path);
  } catch (error) {
    app.toast('error', errorMessage(error));
  }
}

export async function refreshWorkspace(): Promise<void> {
  if (!app.workspace || app.treeLoading) return;
  await app.refreshTree();
}

export async function formatActiveDocument(): Promise<void> {
  const doc = app.activeDoc;
  if (!doc) {
    app.toast('info', '当前没有打开的文档。');
    return;
  }
  if (doc.kind === 'text') {
    app.toast('info', '纯文本无需格式化。');
    return;
  }
  if (doc.conflict) {
    app.openConflict(doc.id);
    return;
  }
  const id = doc.id;
  const before = doc.content;
  let formatted: string;
  try {
    formatted = doc.kind === 'json' ? formatJson(before) : await formatMarkdown(before);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    app.toast('error', doc.kind === 'json' ? detail : `格式化失败：${detail}`);
    return;
  }
  const latest = app.findDoc(id);
  if (!latest) return;
  if (latest.content !== before) {
    app.toast('info', '文档在格式化期间发生了变化，未覆盖你的新内容。');
    return;
  }
  if (formatted === before || formatted === `${before}\n`) {
    app.toast('info', '这份文档已经很整洁了。');
    return;
  }
  if (app.replaceDocumentContent(id, formatted)) {
    app.toast('success', '已格式化，将自动保存到本地文件。');
  }
}

export async function openSafeExternalLink(href: string): Promise<void> {
  const trimmed = href.trim();
  if (!/^(https?:|mailto:)/i.test(trimmed)) {
    app.toast('info', '只允许打开 http、https 或 mailto 链接。');
    return;
  }
  try {
    await openExternalUrl(trimmed);
  } catch (error) {
    app.toast('error', errorMessage(error));
  }
}

export function pathBaseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
