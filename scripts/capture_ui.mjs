import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspaceRoots = [
  path.join(projectRoot, 'examples', '示例工作区'),
  path.join(projectRoot, 'examples', '资料库'),
];
const outDir = path.join(projectRoot, 'design', 'screenshots');
const baseUrl = process.env.LORUNE_URL || 'http://127.0.0.1:4173';
await mkdir(outDir, { recursive: true });

const textExtensions = new Set([
  'txt', 'text', 'log', 'csv', 'tsv', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf',
  'properties', 'xml', 'html', 'htm', 'svg', 'css', 'scss', 'sass', 'less', 'js', 'mjs',
  'cjs', 'jsx', 'ts', 'tsx', 'py', 'rs', 'go', 'java', 'kt', 'kts', 'c', 'h', 'cc', 'cpp',
  'cxx', 'hpp', 'cs', 'rb', 'php', 'swift', 'mm', 'sh', 'bash', 'zsh', 'fish', 'ps1',
  'bat', 'cmd', 'sql', 'graphql', 'gql', 'vue', 'svelte', 'astro', 'env', 'gitignore',
  'dockerignore', 'editorconfig', 'lock',
]);

const kindOf = (name) => {
  const ext = path.extname(name).toLowerCase();
  if (['.md', '.markdown', '.mdown', '.mkd'].includes(ext)) return 'markdown';
  if (ext === '.json') return 'json';
  if (!ext || textExtensions.has(ext.slice(1))) return 'text';
  return 'other';
};

const allFiles = {};

async function buildTree(root) {
  const files = {};
  const relativeToRoot = (full) => path.relative(root, full).split(path.sep).join('/');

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
        const record = {
          path: full,
          name: entry.name,
          relativePath: rel,
          kind: kindOf(entry.name),
          content,
          size: info.size,
          modifiedMs: Math.floor(info.mtimeMs),
        };
        files[full] = record;
        allFiles[full] = record.kind === 'other' ? null : record;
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

  const entries = await walk(root);
  let dirCount = 0;
  const countDirs = (nodes) => {
    for (const node of nodes) {
      if (node.isDir) {
        dirCount += 1;
        countDirs(node.children);
      }
    }
  };
  countDirs(entries);
  return {
    root,
    name: path.basename(root),
    entries,
    fileCount: Object.keys(files).length,
    dirCount,
    truncated: false,
  };
}

const trees = [];
for (const root of workspaceRoots) trees.push(await buildTree(root));
const treesByRoot = Object.fromEntries(trees.map((tree) => [tree.root, tree]));
const imageDataByPath = {};
async function collectImages(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await collectImages(full);
    else if (/\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(entry.name)) {
      const bytes = await readFile(full);
      const ext = path.extname(entry.name).toLowerCase();
      const mime =
        ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.svg'
            ? 'image/svg+xml'
            : ext === '.ico'
              ? 'image/x-icon'
              : `image/${ext.slice(1)}`;
      imageDataByPath[full.split(path.sep).join('/')] = `data:${mime};base64,${bytes.toString('base64')}`;
    }
  }
}
for (const root of workspaceRoots) await collectImages(root);
const firstRoot = trees[0].root;
const initial = allFiles[path.join(firstRoot, '欢迎回来.md')];
const relativeInitial = initial.relativePath;

const chromePath = [
  process.env.LORUNE_CHROME_PATH || process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((candidate) => candidate && existsSync(candidate));
if (!chromePath) throw new Error('Chrome not found; set LORUNE_CHROME_PATH or CHROME_PATH to its executable.');

const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--force-color-profile=srgb', '--disable-features=Translate'],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
  colorScheme: 'light',
  locale: 'zh-CN',
});

await context.addInitScript(({ trees, treesByRoot, files, workspaceRoots, imageDataByPath, lastDocument, prefs }) => {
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
  let opened = [];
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
        case 'startup_file':
          return null;
        case 'open_workspace': {
          const tree = treesByRoot[args.path];
          if (!tree) throw { code: 'WORKSPACE_NOT_FOUND', message: '无法读取这个文件夹。' };
          if (!opened.some((item) => item.root === tree.root)) opened.push(tree);
          return clone(tree);
        }
        case 'list_workspaces':
          return clone(opened);
        case 'remove_workspace':
          opened = opened.filter((tree) => tree.root !== args.root);
          return null;
        case 'read_text_file': {
          const file = files[args.path];
          if (!file) throw { code: 'FILE_NOT_FOUND', message: '文件不存在或已被移动。' };
          return {
            path: file.path, name: file.name, relativePath: file.relativePath,
            kind: file.kind, content: file.content, ...snapshot(file),
          };
        }
        case 'read_local_image': {
          if (/^[a-z][a-z0-9+.-]*:/i.test(args.src.trim())) {
            throw { code: 'REMOTE_IMAGE_BLOCKED', message: '阅读视图不会自动加载外部图片。' };
          }
          const decoded = decodeURIComponent(args.src.split(/[?#]/)[0].trim());
          const parts = args.docPath.split(/[\\/]/);
          parts.pop();
          for (const part of decoded.split('/')) {
            if (!part || part === '.') continue;
            if (part === '..') parts.pop();
            else parts.push(part);
          }
          const dataUrl = imageDataByPath[parts.join('/')];
          if (!dataUrl) throw { code: 'IMAGE_NOT_FOUND', message: '找不到这张图片。' };
          return dataUrl;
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
    // First visit only: reloads later in this script change theme/workspaces on purpose.
    if (!localStorage.getItem('lorune.preferences.v1')) {
      localStorage.setItem('lorune.preferences.v1', JSON.stringify(prefs));
      localStorage.setItem('lorune.workspaces.v1', JSON.stringify(workspaceRoots));
      localStorage.setItem('lorune.lastDocument.v1', JSON.stringify(lastDocument));
    }
  } catch {
    // The script is evaluated again for the actual page where storage works.
  }
}, {
  trees,
  treesByRoot,
  files: allFiles,
  imageDataByPath,
  workspaceRoots,
  lastDocument: { root: firstRoot, relativePath: relativeInitial },
  prefs: {
    theme: 'system', fontSize: 16, measure: 'comfortable', autoSave: true, sidebarOpen: true, aiOpen: false,
    sidebarWidth: 252, aiWidth: 360,
  },
});

const page = await context.newPage();
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') {
    consoleErrors.push(message.text());
    console.error('[browser error]', message.text());
  }
});
page.on('pageerror', (error) => {
  consoleErrors.push(`pageerror: ${error.message}`);
  console.error('[browser pageerror]', error.stack || error.message);
});

async function ready() {
  // Markdown opens in the reading view by default; code files still land in
  // the editor. Wait for a *visible* surface — the editor stays mounted (but
  // hidden) behind the reading view, so waitForSelector on the combined
  // selector would otherwise resolve to the hidden first match.
  await page.waitForFunction(
    () => {
      const shown = (element) => {
        if (!element) return false;
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      };
      return (
        shown(document.querySelector('.md-body')) ||
        [...document.querySelectorAll('.cm-editor .cm-content')].some(shown)
      );
    },
    { timeout: 30000 },
  );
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

const groupNames = await page.locator('.sidebar .group-name').allInnerTexts();
const sidebarSummary = await page.locator('.sidebar .tree-summary').first().innerText();
if (groupNames.length !== 2) throw new Error(`expected 2 workspace groups, found ${JSON.stringify(groupNames)}`);
console.log('multi-folder sidebar:', { groupNames, sidebarSummary });
if ((await page.locator('.md-body').count()) === 0) throw new Error('Markdown should open in the reading view by default');
await page.locator('.view-switch button').nth(0).click();
await page.waitForSelector('.cm-editor .cm-content');
await page.waitForTimeout(300);
await capture('01-writing-light.png');

// Code files open in the editor with syntax highlighting and folding gutters.
await page.locator('.tree-row').filter({ hasText: '示例脚本.ts' }).click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('示例脚本.ts'));
await page.waitForSelector('.cm-editor .cm-content:visible');
await page.waitForSelector('.cm-foldGutter', { timeout: 15000 });
await page.waitForFunction(() => document.querySelectorAll('.cm-foldGutter .cm-gutterElement').length > 0);
await page.waitForTimeout(500);
await capture('12-code-light.png');

// Python files get the same multi-colour token palette (keywords, strings,
// definitions, builtins, numbers, comments), not just the TypeScript grammar.
await page.locator('.tree-row').filter({ hasText: '示例脚本.py' }).click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('示例脚本.py'));
await page.waitForSelector('.cm-editor .cm-content:visible');
await page.waitForFunction(
  () =>
    [...document.querySelectorAll('.cm-editor')].some(
      (editor) =>
        editor.getBoundingClientRect().width > 0 &&
        editor.getBoundingClientRect().height > 0 &&
        editor.querySelectorAll('.cm-foldGutter .cm-gutterElement').length > 0,
    ),
  { timeout: 15000 },
);
await page.waitForTimeout(500);
const pythonTokenColors = await page
  .locator('.cm-content .cm-line span')
  .evaluateAll((elements) => [...new Set(elements.map((element) => getComputedStyle(element).color))]);
console.log('python token colours:', pythonTokenColors);
if (new Set(pythonTokenColors).size < 4) {
  throw new Error(`Python syntax colours are not distinct enough: ${JSON.stringify(pythonTokenColors)}`);
}
await capture('13-python-light.png');

// Opening a file from the second folder must work without switching folders.
await page.locator('.tree-row').filter({ hasText: '阅读笔记.md' }).click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('阅读笔记.md'));
console.log('cross-folder open:', await page.locator('.tab.active .tab-name').innerText());
await page.locator('.tab-main').filter({ hasText: '欢迎回来.md' }).first().click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('欢迎回来.md'));

await page.locator('.view-switch button').nth(1).click();
await page.waitForTimeout(1200);
await page.waitForSelector('.md-body');
await page.waitForTimeout(500);
await capture('02-reading-light.png');

// Rich Markdown: math, local image, Mermaid, task list and footnotes.
await page.locator('.tree-row').filter({ hasText: '高级排版.md' }).click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('高级排版.md'));
await page.waitForSelector('.md-body .katex', { timeout: 15000 });
await page.waitForSelector('.md-body .md-mermaid svg', { timeout: 20000 });
await page.waitForSelector('.md-body .md-image-resolved img', { timeout: 15000 });
await page.waitForTimeout(400);
await capture('07-advanced-light.png');
await page.locator('.reading-view').evaluate((element) => {
  element.querySelector('.md-mermaid')?.scrollIntoView({ block: 'center' });
});
await page.waitForTimeout(300);
await capture('08-mermaid-light.png');

// Lightbox: diagrams open as their own zoomable / pannable surface instead of
// forcing the reader to squint at an inline auto-fit.
const inlineDiagram = page.locator('.md-body .md-mermaid.md-mermaid-rendered').first();
const inlineDiagramInfo = await inlineDiagram.evaluate((element) => {
  const svg = element.querySelector('svg');
  const box = svg?.getBoundingClientRect();
  return {
    width: Number(element.dataset.diagramWidth),
    height: Number(element.dataset.diagramHeight),
    inlineWidth: box?.width,
    cursor: getComputedStyle(element).cursor,
  };
});
console.log('inline mermaid:', inlineDiagramInfo);
if (!(inlineDiagramInfo.width > 0) || inlineDiagramInfo.cursor !== 'zoom-in') {
  throw new Error(`inline mermaid is not prepared for the lightbox: ${JSON.stringify(inlineDiagramInfo)}`);
}
await inlineDiagram.click();
await page.waitForSelector('dialog.image-lightbox[open]');
await page.waitForTimeout(400);
const diagramDialog = await page.evaluate(() => {
  const dialog = document.querySelector('dialog.image-lightbox');
  const canvas = dialog.querySelector('.lightbox-canvas');
  const svg = dialog.querySelector('.lightbox-diagram svg');
  const box = canvas.getBoundingClientRect();
  return {
    label: dialog.getAttribute('aria-label'),
    caption: dialog.querySelector('.lightbox-caption')?.textContent?.trim(),
    zoom: dialog.querySelector('.lightbox-zoom')?.textContent?.trim(),
    canvas: [Math.round(box.width), Math.round(box.height)],
    svg: svg ? [Math.round(svg.getBoundingClientRect().width), Math.round(svg.getBoundingClientRect().height)] : null,
    clipped: canvas.scrollWidth > canvas.clientWidth || canvas.scrollHeight > canvas.clientHeight,
  };
});
console.log('diagram lightbox:', diagramDialog);
if (diagramDialog.caption !== '一张流程图') throw new Error(`diagram caption was ${diagramDialog.caption}`);
if (!diagramDialog.svg || diagramDialog.svg[0] < 200) throw new Error('diagram was not enlarged inside the lightbox');
await capture('16-lightbox-diagram-light.png');

// 100% is the diagram's natural size; the plus button steps 100 -> 125%.
await page.locator('dialog.image-lightbox .lightbox-text-btn', { hasText: '100%' }).click();
await page.waitForTimeout(200);
const zoomAt100 = (await page.locator('dialog.image-lightbox .lightbox-zoom').innerText()).trim();
await page.locator('dialog.image-lightbox button[aria-label="放大"]').click();
await page.waitForTimeout(200);
const zoomAt125 = (await page.locator('dialog.image-lightbox .lightbox-zoom').innerText()).trim();
if (zoomAt100 !== '100%' || zoomAt125 !== '125%') {
  throw new Error(`diagram zoom buttons did not step 100% -> 125%: ${zoomAt100} -> ${zoomAt125}`);
}
const stageBox = await page.locator('dialog.image-lightbox .lightbox-stage').boundingBox();
await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
await page.mouse.wheel(0, -240);
await page.waitForTimeout(220);
const zoomAfterWheel = (await page.locator('dialog.image-lightbox .lightbox-zoom').innerText()).trim();
if (parseInt(zoomAfterWheel, 10) <= 125) throw new Error(`wheel did not zoom in: ${zoomAfterWheel}`);
const dragBefore = await page.evaluate(() => {
  const stage = document.querySelector('dialog.image-lightbox .lightbox-stage');
  return { left: stage.scrollLeft, top: stage.scrollTop };
});
const dragCanvas = await page.locator('dialog.image-lightbox .lightbox-canvas').boundingBox();
const dragX = Math.min(stageBox.x + stageBox.width - 120, dragCanvas.x + dragCanvas.width / 2);
const dragY = Math.min(stageBox.y + stageBox.height - 80, dragCanvas.y + dragCanvas.height / 2);
await page.mouse.move(dragX, dragY);
await page.mouse.down();
await page.mouse.move(dragX - 150, dragY - 35, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(300);
const dragAfter = await page.evaluate(() => {
  const dialog = document.querySelector('dialog.image-lightbox');
  const stage = dialog?.querySelector('.lightbox-stage');
  return { open: dialog?.open ?? false, left: stage?.scrollLeft ?? -1, top: stage?.scrollTop ?? -1 };
});
console.log('lightbox drag pan:', { before: dragBefore, after: dragAfter });
if (!dragAfter.open) throw new Error('dragging a zoomed diagram closed the lightbox');
if (!(dragAfter.left > dragBefore.left || dragAfter.top > dragBefore.top)) {
  throw new Error(`dragging did not pan the zoomed diagram: ${JSON.stringify({ dragBefore, dragAfter })}`);
}
await page.keyboard.press('Escape');
await page.waitForFunction(() => !document.querySelector('dialog.image-lightbox[open]'));
if (!(await page.locator('.md-body').isVisible())) throw new Error('Escape closed the reading view instead of only the lightbox');

// Local images use the same dialog, with their natural aspect ratio.
await page.locator('.md-body .md-image-resolved').first().click();
await page.waitForSelector('dialog.image-lightbox[open]');
await page.waitForTimeout(350);
const imageDialog = await page.evaluate(() => {
  const dialog = document.querySelector('dialog.image-lightbox');
  const img = dialog.querySelector('img');
  const box = dialog.querySelector('.lightbox-canvas').getBoundingClientRect();
  return {
    caption: dialog.querySelector('.lightbox-caption')?.textContent?.trim(),
    zoom: dialog.querySelector('.lightbox-zoom')?.textContent?.trim(),
    natural: [img?.naturalWidth, img?.naturalHeight],
    box: [Math.round(box.width), Math.round(box.height)],
  };
});
console.log('image lightbox:', imageDialog);
if (!imageDialog.caption?.includes('lorune')) throw new Error(`image caption was ${imageDialog.caption}`);
if (!(imageDialog.box[0] > 100) || Math.abs(imageDialog.box[0] / imageDialog.box[1] - 1) > 0.02) {
  throw new Error(`image lightbox did not preserve the square aspect ratio: ${JSON.stringify(imageDialog.box)}`);
}
await capture('17-lightbox-image-light.png');
const imageZoomBefore = parseInt(imageDialog.zoom, 10);
await page.locator('dialog.image-lightbox button[aria-label="放大"]').click();
await page.waitForTimeout(220);
const imageZoomAfter = parseInt((await page.locator('dialog.image-lightbox .lightbox-zoom').innerText()).trim(), 10);
if (!(imageZoomAfter > imageZoomBefore)) throw new Error(`image zoom did not increase: ${imageZoomBefore} -> ${imageZoomAfter}`);
await page.keyboard.press('1');
await page.waitForTimeout(200);
if ((await page.locator('dialog.image-lightbox .lightbox-zoom').innerText()).trim() !== '100%') {
  throw new Error('keyboard shortcut 1 did not reset the image to 100%');
}
await page.locator('dialog.image-lightbox button[aria-label="关闭预览"]').click();
await page.waitForFunction(() => !document.querySelector('dialog.image-lightbox[open]'));
console.log('lightbox diagram/image zoom, wheel, 100%, Escape, close:', 'ok');

await page.locator('.tab-main').filter({ hasText: '欢迎回来.md' }).first().click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('欢迎回来.md'));
await page.waitForTimeout(250);

await page.locator('.view-switch button').nth(0).click();
await page.waitForSelector('.cm-editor .cm-content');

// The new-file dialog lets the user select which of the open folders receives the file.
await page.locator('.new-tab').click();
await page.waitForSelector('.modal-layer');
await page.waitForTimeout(350);
await capture('06-new-file-root.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

await page.locator('.topbar button[aria-label="打开设置"]').click();
await page.waitForSelector('.settings-panel, [role="dialog"][aria-labelledby="settings-title"]');
await page.waitForTimeout(350);
await capture('03-settings-light.png');
await page.keyboard.press('Escape');

// Switch the stored preference to dark and reload. The UI is shown in its reading view.
await page.evaluate(() => {
  const stored = JSON.parse(localStorage.getItem('lorune.preferences.v1') || '{}');
  stored.theme = 'dark';
  localStorage.setItem('lorune.preferences.v1', JSON.stringify(stored));
});
await page.reload({ waitUntil: 'networkidle' });
await ready();
await page.locator('.view-switch button').nth(0).click();
await page.waitForSelector('.cm-editor .cm-content');
await page.waitForTimeout(400);
await capture('11-editing-dark.png');
await page.locator('.tree-row').filter({ hasText: '示例脚本.py' }).click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('示例脚本.py'));
await page.waitForSelector('.cm-editor .cm-content:visible');
await page.waitForFunction(
  () =>
    [...document.querySelectorAll('.cm-editor')].some(
      (editor) =>
        editor.getBoundingClientRect().width > 0 &&
        editor.getBoundingClientRect().height > 0 &&
        editor.querySelectorAll('.cm-foldGutter .cm-gutterElement').length > 0,
    ),
  { timeout: 15000 },
);
await page.waitForTimeout(400);
await capture('15-python-dark.png');
await page.locator('.tree-row').filter({ hasText: '欢迎回来.md' }).click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('欢迎回来.md'));
await page.waitForSelector('.md-body');
await page.locator('.view-switch button').nth(1).click();
await page.waitForSelector('.md-body');
await page.waitForTimeout(500);
await capture('04-reading-dark.png');

// The dialog uses the same light canvas in dark mode while its chrome stays dark.
await page.locator('.tree-row').filter({ hasText: '高级排版.md' }).click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('高级排版.md'));
await page.waitForSelector('.md-body .md-mermaid svg', { timeout: 20000 });
await page.waitForSelector('.md-body .md-image-resolved img', { timeout: 15000 });
await page.locator('.md-body .md-mermaid.md-mermaid-rendered').first().click();
await page.waitForSelector('dialog.image-lightbox[open]');
await page.waitForTimeout(400);
await capture('18-lightbox-diagram-dark.png');
await page.keyboard.press('Escape');
await page.waitForFunction(() => !document.querySelector('dialog.image-lightbox[open]'));
await page.locator('.tab-main').filter({ hasText: '欢迎回来.md' }).first().click();
await page.waitForFunction(() => document.querySelector('.tab.active .tab-name')?.textContent?.includes('欢迎回来.md'));
await page.waitForTimeout(250);

// Return to the light palette for the assistant introduction.
await page.evaluate(() => {
  const stored = JSON.parse(localStorage.getItem('lorune.preferences.v1') || '{}');
  stored.theme = 'light';
  localStorage.setItem('lorune.preferences.v1', JSON.stringify(stored));
});
await page.reload({ waitUntil: 'networkidle' });
await ready();
await page.locator('.view-switch button').nth(0).click();
await page.waitForSelector('.cm-editor .cm-content');
await page.waitForTimeout(300);

// The floating assistant, still unconfigured: shows the privacy model and entry points.
await page.locator('button[aria-label="切换 AI 助手"]').click();
await page.waitForSelector('.ai-panel, aside[aria-label="AI 助手"]');
await page.waitForTimeout(500);
await capture('05-ai-assistant.png');

// Collapsing the sidebar moves the brand into a compact top-bar leading slot.
await page.locator('button[aria-label="切换 AI 助手"]').click();
await page.waitForSelector('.brand-bar .brand-word');
await page.locator('.brand-collapse').click();
await page.waitForSelector('.topbar-leading .brand-name');
if ((await page.locator('.brand-bar').count()) !== 0) throw new Error('sidebar still visible after collapse');
if ((await page.locator('.topbar-leading .brand-name').innerText()).trim() !== 'lorune') {
  throw new Error('top-bar brand wordmark missing after sidebar collapse');
}
await page.waitForTimeout(300);
await capture('09-sidebar-collapsed-light.png');
await page.locator('.topbar-leading button[aria-label="展开文件栏"]').click();
await page.waitForSelector('.brand-bar .brand-word');
if ((await page.locator('.topbar-leading').count()) !== 0) throw new Error('compact top-bar brand lingered after expand');

// Focus mode keeps its own minimal exit bar and hides both top bar and sidebar.
await page.locator('.topbar button[aria-label="进入专注模式"]').click();
await page.waitForSelector('.focus-bar');
if ((await page.locator('.topbar').count()) !== 0) throw new Error('top bar visible in focus mode');
if ((await page.locator('.brand-bar').count()) !== 0) throw new Error('sidebar visible in focus mode');
await page.waitForTimeout(300);
await capture('10-focus-light.png');
await page.locator('.focus-exit').click();
await page.waitForSelector('.topbar');
console.log('sidebar collapse / focus mode:', 'ok');

// Side panels resize by drag, persist in preferences and reset with the keyboard.
await page.locator('button[aria-label="切换 AI 助手"]').click();
await page.waitForSelector('.ai-panel');
if ((await page.locator('.view-switch button').count()) === 2) {
  await page.locator('.view-switch button').nth(1).click();
  await page.waitForSelector('.md-body');
}
await page.waitForTimeout(300);
const widthOf = async (locator) => Math.round((await locator.boundingBox()).width);
const sidebarLocator = page.locator('aside.sidebar');
const assistantLocator = page.locator('.ai-panel');
const sidebarStart = await widthOf(sidebarLocator);
const sidebarHandle = page.locator('.panel-resizer.sidebar');
const sidebarHandleBox = await sidebarHandle.boundingBox();
await page.mouse.move(sidebarHandleBox.x + sidebarHandleBox.width / 2, sidebarHandleBox.y + 300);
await page.mouse.down();
await page.mouse.move(sidebarHandleBox.x + sidebarHandleBox.width / 2 + 90, sidebarHandleBox.y + 300, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(250);
const sidebarWide = await widthOf(sidebarLocator);
if (sidebarWide !== sidebarStart + 90) throw new Error(`sidebar drag expected ${sidebarStart + 90}, got ${sidebarWide}`);

const assistantStart = await widthOf(assistantLocator);
const assistantHandle = page.locator('.panel-resizer.assistant');
const assistantHandleBox = await assistantHandle.boundingBox();
await page.mouse.move(assistantHandleBox.x + assistantHandleBox.width / 2, assistantHandleBox.y + 300);
await page.mouse.down();
await page.mouse.move(assistantHandleBox.x + assistantHandleBox.width / 2 - 60, assistantHandleBox.y + 300, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(250);
const assistantWide = await widthOf(assistantLocator);
if (assistantWide !== assistantStart + 60) throw new Error(`assistant drag expected ${assistantStart + 60}, got ${assistantWide}`);
const storedWidths = await page.evaluate(() => {
  const preferences = JSON.parse(localStorage.getItem('lorune.preferences.v1') || '{}');
  return { sidebarWidth: preferences.sidebarWidth, aiWidth: preferences.aiWidth };
});
console.log('panel drag:', { sidebarStart, sidebarWide, assistantStart, assistantWide, storedWidths });
if (storedWidths.sidebarWidth !== sidebarWide || storedWidths.aiWidth !== assistantWide) {
  throw new Error(`panel widths were not persisted: ${JSON.stringify(storedWidths)}`);
}
await page.waitForTimeout(250);
await capture('14-resized-panels.png');

await page.reload({ waitUntil: 'networkidle' });
await ready();
await page.waitForSelector('.ai-panel');
await page.waitForTimeout(400);
if ((await widthOf(page.locator('aside.sidebar'))) !== sidebarWide) throw new Error('sidebar width did not survive reload');
if ((await widthOf(page.locator('.ai-panel'))) !== assistantWide) throw new Error('assistant width did not survive reload');

const resizerKeyboard = page.locator('.panel-resizer.sidebar');
await resizerKeyboard.focus();
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(120);
if ((await widthOf(page.locator('aside.sidebar'))) !== sidebarWide + 16) throw new Error('ArrowRight should widen the sidebar by 16px');
await page.keyboard.press('Shift+ArrowRight');
await page.waitForTimeout(120);
if ((await widthOf(page.locator('aside.sidebar'))) !== sidebarWide + 64) throw new Error('Shift+ArrowRight should widen the sidebar by 48px');
await page.keyboard.press('Home');
await page.waitForTimeout(150);
if ((await widthOf(page.locator('aside.sidebar'))) !== 252) throw new Error('Home should reset the sidebar to 252px');
await page.locator('.panel-resizer.assistant').dblclick();
await page.waitForTimeout(150);
if ((await widthOf(page.locator('.ai-panel'))) !== 360) throw new Error('double-click should reset the assistant to 360px');
console.log('panel resize persistence / keyboard / reset:', 'ok');
await page.locator('button[aria-label="切换 AI 助手"]').click();
await page.waitForTimeout(200);

// The empty first-run page is intentionally sparse and monochrome.
await page.evaluate(() => {
  localStorage.setItem('lorune.workspaces.v1', '[]');
  localStorage.removeItem('lorune.lastDocument.v1');
  const stored = JSON.parse(localStorage.getItem('lorune.preferences.v1') || '{}');
  stored.theme = 'light';
  stored.aiOpen = false;
  stored.sidebarOpen = true;
  localStorage.setItem('lorune.preferences.v1', JSON.stringify(stored));
});
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('.empty-panel', { timeout: 10000 });
await page.waitForTimeout(350);
await capture('00-welcome-light.png');

console.log('console errors:', consoleErrors.length ? consoleErrors : 'none');
await browser.close();
