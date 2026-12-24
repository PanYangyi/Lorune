import { chooseWorkspaceFolders, errorMessage, openExternalUrl } from './api';
import { codeLanguageLabelForFileName, prettierParserForFileName } from './codeLanguages';
import { formatCodeFile, formatJson, formatMarkdown } from './format';
import { app } from './state/app.svelte';

/** Additively opens one or more folders; existing roots and open tabs stay put. */
export async function chooseAndAddFolders(): Promise<void> {
  if (app.loadingWorkspace) return;
  try {
    const paths = await chooseWorkspaceFolders();
    if (paths.length === 0) return;
    await app.addWorkspacePaths(paths);
  } catch (error) {
    app.toast('error', errorMessage(error));
  }
}

export async function refreshWorkspace(): Promise<void> {
  if (app.workspaces.length === 0 || app.treeLoading) return;
  await app.refreshTree();
}

export async function formatActiveDocument(): Promise<void> {
  const doc = app.activeDoc;
  if (!doc) {
    app.toast('info', '当前没有打开的文档。');
    return;
  }
  if (doc.kind === 'text' && !prettierParserForFileName(doc.name)) {
    const label = codeLanguageLabelForFileName(doc.name);
    app.toast('info', label === '文本' ? '纯文本无需格式化。' : `${label} 暂不支持自动格式化，原文未改动。`);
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
    if (doc.kind === 'json') {
      formatted = formatJson(before);
    } else if (doc.kind === 'markdown') {
      formatted = await formatMarkdown(before);
    } else {
      const code = await formatCodeFile(before, doc.name);
      if (code === null) {
        app.toast('info', `${codeLanguageLabelForFileName(doc.name)} 暂不支持自动格式化，原文未改动。`);
        return;
      }
      formatted = code;
    }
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
