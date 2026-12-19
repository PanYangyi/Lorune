import { chromium } from 'playwright-core';
import { readdir, readFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspace = path.join(projectRoot, 'examples', '示例工作区');
const outDir = path.join(projectRoot, 'design', 'screenshots');
const baseUrl = process.env.JIANMO_URL || 'http://127.0.0.1:4173';
await mkdir(outDir, { recursive: true });

const kindOf = (name) => {
  const ext = path.extname(name).toLowerCase();
  if (['.md', '.markdown', '.mdown', '.mkd'].includes(ext)) return 'markdown';
  if (ext === '.json') return 'json';
  if (['.txt', '.text', '.log'].includes(ext)) return 'text';
  return 'other';
};

const files = {};
const relative = (full) => path.relative(workspace, full).split(path.sep).join('/');
const modified = Date.now() - 8 * 60 * 1000;

async function walk(dir, relativeDir = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  const nodes = [];
  for (const entry of entries) {
    if (entry.name === '.DS_Store') continue;
    const full = path.join(dir, entry.name);
    const rel = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      const info = await stat(full);
      nodes.push({
        name: entry.name,
        path: full,
        relativePath: rel,
        isDir: true,
        kind: 'directory',
        size: 0,
        modifiedMs: Math.floor(info.mtimeMs),
        children: await walk(full, rel),
      });
    } else {
      const info = await stat(full);
      const content = await readFile(full, 'utf8');
      files[full] = {
        path: full,
        name: entry.name,
        relativePath: rel,
        kind: kindOf(entry.name),
        content,
        size: info.size,
        modifiedMs: Math.floor(info.mtimeMs),
      };
      nodes.push({
        name: entry.name,
        path: full,
        relativePath: rel,
        isDir: false,
        kind: kindOf(entry.name),
        size: info.size,
        modifiedMs: Math.floor(info.mtimeMs),
        children: [],
      });
    }
  }
  return nodes;
}

const entries = await walk(workspace);
const tree = {
  root: workspace,
  name: path.basename(workspace),
  entries,
  fileCount: Object.keys(files).length,
  dirCount: entries.filter((entry) => entry.isDir).length,
  truncated: false,
};
const initial = files[path.join(workspace, '欢迎回来.md')];
const allFiles = Object.fromEntries(Object.entries(files).map(([key, entry]) => [key, entry.kind === 'other' ? null : entry]));

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--force-color-profile=srgb', '--disable-features=Translate'],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
  colorScheme: 'light',
  locale: 'zh-CN',
});

await context.addInitScript(({ tree, files, root, lastPath, prefs }) => {
  window.__keylog = [];
  window.addEventListener('keydown', (event) => {
    window.__keylog.push({ key: event.key, code: event.code, meta: event.metaKey, ctrl: event.ctrlKey, shift: event.shiftKey, alt: event.altKey, target: event.target?.tagName });
  }, true);
  const hash = (text) => {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const callbacks = new Map();
  let nextCallback = 1;
  const snapshot = (file) => ({
    exists: true,
    size: new TextEncoder().encode(file.content).length,
    modifiedMs: file.modifiedMs,
    revision: hash(file.content),
  });
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, windows: [], webviews: [] },
    transformCallback(callback, once) {
      const id = nextCallback++;
      callbacks.set(id, { callback, once });
      return id;
    },
    unregisterCallback(id) { callbacks.delete(id); },
    convertFileSrc(value) { return value; },
    async invoke(cmd, args = {}) {
      switch (cmd) {
        case 'open_workspace':
        case 'list_tree':
          return clone(tree);
        case 'read_text_file': {
          const file = files[args.path];
          if (!file) throw { code: 'FILE_NOT_FOUND', message: '文件不存在或已被移动。' };
          return {
            path: file.path, name: file.name, relativePath: file.relativePath,
            kind: file.kind, content: file.content, ...snapshot(file),
          };
        }
        case 'get_file_snapshot':
        case 'get_file_meta': {
          const file = files[args.path];
          if (!file) return { exists: false };
          return snapshot(file);
        }
        case 'save_text_file': {
          const file = files[args.path];
          if (!file) throw { code: 'FILE_NOT_FOUND', message: '文件不存在。' };
          if (args.expectedRevision && args.expectedRevision !== hash(file.content)) {
            return { saved: false, conflictRevision: hash(file.content) };
          }
          file.content = args.content;
          file.modifiedMs = Date.now();
          return { saved: true, revision: hash(file.content), modifiedMs: file.modifiedMs };
        }
        case 'restore_text_file': {
          const file = files[args.path];
          if (!file) throw { code: 'FILE_NOT_FOUND', message: '文件不存在。' };
          file.content = args.content;
          file.modifiedMs = Date.now();
          return { saved: true, revision: hash(file.content), modifiedMs: file.modifiedMs };
        }
        case 'plugin:event|listen':
          return 1;
        case 'plugin:event|unlisten':
          return null;
        case 'plugin:dialog|open':
        case 'plugin:dialog|save':
        case 'plugin:dialog|message':
        case 'plugin:dialog|confirm':
        case 'plugin:dialog|ask':
          return null;
        case 'ai_has_api_key':
          return false;
        case 'ai_load_chat_history':
          return null;
        case 'open_external_url':
          return null;
        default:
          console.warn('[mock] unhandled command', cmd, args);
          return null;
      }
    },
  };
  try {
    // First visit only: reloads later in this script change the theme on purpose.
    if (!localStorage.getItem('jianmo.preferences.v1')) {
      localStorage.setItem('jianmo.preferences.v1', JSON.stringify(prefs));
      localStorage.setItem('jianmo.lastWorkspace.v1', root);
      localStorage.setItem('jianmo.lastDocument.v1', JSON.stringify({ root, relativePath: lastPath }));
    }
  } catch {
    // The script is evaluated again for the actual page where storage works.
  }
}, { tree, files: allFiles, root: tree.root, lastPath: initial.relativePath, prefs: {
  theme: 'system', fontSize: 16, measure: 'comfortable', autoSave: true, sidebarOpen: true, aiOpen: false,
} });

const page = await context.newPage();
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

async function ready() {
  await page.waitForSelector('.cm-editor .cm-content', { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
}

const capture = async (name) => {
  const target = path.join(outDir, name);
  await page.screenshot({ path: target, type: 'png' });
  console.log('saved', target);
};

await page.goto(baseUrl, { waitUntil: 'networkidle' });
await ready();
console.log('after boot:', {
  modal: await page.locator('.modal-layer').count(),
  keys: await page.evaluate(() => window.__keylog),
  active: await page.evaluate(() => document.activeElement?.tagName + ' ' + (document.activeElement?.getAttribute('aria-label') ?? '')),
  consoleErrors,
});
await capture('01-writing-light.png');

await page.locator('.view-switch button').nth(1).click();
await page.waitForSelector('.md-body');
await page.waitForTimeout(500);
await capture('02-reading-light.png');

await page.locator('.view-switch button').nth(0).click();
await page.waitForSelector('.cm-editor .cm-content');
await page.locator('button[aria-label="打开设置"]').click();
await page.waitForSelector('.settings-panel, [role="dialog"][aria-labelledby="settings-title"]');
await page.waitForTimeout(350);
await capture('03-settings-light.png');
await page.keyboard.press('Escape');

// Switch the stored preference to dark and reload. The UI is shown in its reading view.
await page.evaluate(() => {
  const stored = JSON.parse(localStorage.getItem('jianmo.preferences.v1') || '{}');
  stored.theme = 'dark';
  localStorage.setItem('jianmo.preferences.v1', JSON.stringify(stored));
});
await page.reload({ waitUntil: 'networkidle' });
await ready();
await page.locator('.view-switch button').nth(1).click();
await page.waitForSelector('.md-body');
await page.waitForTimeout(500);
await capture('04-reading-dark.png');

// Return to the light palette for the assistant introduction.
await page.evaluate(() => {
  const stored = JSON.parse(localStorage.getItem('jianmo.preferences.v1') || '{}');
  stored.theme = 'light';
  localStorage.setItem('jianmo.preferences.v1', JSON.stringify(stored));
});
await page.reload({ waitUntil: 'networkidle' });
await ready();

// The floating assistant, still unconfigured: shows the privacy model and entry points.
await page.locator('button[aria-label="切换 AI 助手"]').click();
await page.waitForSelector('.ai-panel, aside[aria-label="AI 助手"]');
await page.waitForTimeout(500);
await capture('05-ai-assistant.png');

console.log('console errors:', consoleErrors.length ? consoleErrors : 'none');
await browser.close();
