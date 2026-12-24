/**
 * Browser-level smoke test for the local file-management flows.
 *
 * The Tauri commands are replaced with a small in-memory filesystem so the
 * real Svelte UI can be exercised without touching the user's folders.
 * Start `npm run preview -- --host 127.0.0.1 --port 4173` before running.
 */
import { chromium } from 'playwright-core';

const chromePath =
  process.env.CHROME_PATH ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const url = process.env.LORUNE_URL || 'http://127.0.0.1:4173';

const ROOT_A = '/mock/写作空间';
const ROOT_B = '/mock/资料库';
let revision = 0;

const file = (name, content = '') => ({
  name,
  isDir: false,
  content,
  modifiedMs: Date.now(),
  revision: `r${++revision}`,
});
const dir = (name, children = []) => ({ name, isDir: true, children });
const roots = new Map([
  [
    ROOT_A,
    {
      name: '写作空间',
      entries: [
        file('开始.md', '# 开始\n\n在这里开始写作。'),
        dir('笔记', [file('计划.md', '# 计划\n\n- 写下第一行')]),
      ],
    },
  ],
  [ROOT_B, { name: '资料库', entries: [file('参考.md', '# 参考\n\n另一个工作区。')] }],
]);
const opened = [];

function kindFor(name) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.mdown')) {
    return 'markdown';
  }
  if (lower.endsWith('.json')) return 'json';
  if (/\.(txt|text|log|csv|tsv|ya?ml|toml|ini|conf|xml)$/.test(lower)) return 'text';
  return 'other';
}

function buildEntry(entry, parent, relativeParent) {
  const path = `${parent}/${entry.name}`;
  const relativePath = relativeParent ? `${relativeParent}/${entry.name}` : entry.name;
  if (entry.isDir) {
    return {
      name: entry.name,
      path,
      relativePath,
      isDir: true,
      kind: 'directory',
      modifiedMs: entry.modifiedMs ?? 0,
      children: entry.children.map((child) => buildEntry(child, path, relativePath)),
    };
  }
  return {
    name: entry.name,
    path,
    relativePath,
    isDir: false,
    kind: kindFor(entry.name),
    size: entry.content.length,
    modifiedMs: entry.modifiedMs,
    children: [],
  };
}

function buildTree(root) {
  const source = roots.get(root);
  const tree = {
    root,
    name: source.name,
    entries: source.entries.map((entry) => buildEntry(entry, root, '')),
    fileCount: 0,
    dirCount: 0,
    truncated: false,
  };
  const count = (node) => {
    if (node.isDir) {
      tree.dirCount += 1;
      (node.children || []).forEach(count);
    } else {
      tree.fileCount += 1;
    }
  };
  tree.entries.forEach(count);
  return tree;
}

function locate(path) {
  for (const root of roots.keys()) {
    const source = roots.get(root);
    const visit = (entries, parent) => {
      for (let index = 0; index < entries.length; index += 1) {
        const node = entries[index];
        if (`${parent}/${node.name}` === path) return { root, parent, entries, index, node };
        if (node.isDir) {
          const found = visit(node.children, `${parent}/${node.name}`);
          if (found) return found;
        }
      }
      return null;
    };
    const found = visit(source.entries, root);
    if (found) return found;
  }
  return null;
}

function fail(code, message) {
  return Promise.reject(new Error(`${code}: ${message}`));
}

const invokeInner = async (command, args = {}) => {
  switch (command) {
    case 'open_workspace': {
      if (!roots.has(args.path)) return fail('FILE_NOT_FOUND', '找不到这个文件夹。');
      if (!opened.includes(args.path)) opened.push(args.path);
      return buildTree(args.path);
    }
    case 'list_workspaces':
      return opened.map(buildTree);
    case 'remove_workspace': {
      const index = opened.indexOf(args.root);
      if (index >= 0) opened.splice(index, 1);
      return null;
    }
    case 'read_text_file': {
      const found = locate(args.path);
      if (!found || found.node.isDir) return fail('NOT_A_FILE', '这个文件不存在。');
      const doc = buildEntry(found.node, found.parent, '');
      return {
        path: doc.path,
        name: doc.name,
        relativePath: doc.relativePath,
        kind: doc.kind,
        content: found.node.content,
        revision: found.node.revision,
        size: found.node.content.length,
        modifiedMs: found.node.modifiedMs,
      };
    }
    case 'get_file_meta':
    case 'get_file_snapshot': {
      const found = locate(args.path);
      if (!found || found.node.isDir) return { exists: false };
      return {
        exists: true,
        size: found.node.content.length,
        modifiedMs: found.node.modifiedMs,
        revision: found.node.revision,
      };
    }
    case 'save_text_file': {
      const found = locate(args.path);
      if (!found || found.node.isDir) return fail('NOT_A_FILE', '这个文件不存在。');
      found.node.content = String(args.content ?? '');
      found.node.modifiedMs = Date.now();
      found.node.revision = `r${++revision}`;
      return {
        saved: true,
        revision: found.node.revision,
        modifiedMs: found.node.modifiedMs,
      };
    }
    case 'create_text_file': {
      const rootTree = roots.get(args.root);
      if (!rootTree) return fail('INVALID_PATH', '未知的工作区。');
      let name = String(args.name || '').trim();
      if (!name) return fail('INVALID_NAME', '请先填写名称。');
      if (!name.includes('.')) {
        name += args.kind === 'json' ? '.json' : args.kind === 'text' ? '.txt' : '.md';
      }
      const parent = args.parent || args.root;
      const foundParent = parent === args.root ? { entries: rootTree.entries } : locate(parent);
      if (!foundParent || (parent !== args.root && !foundParent.node.isDir)) {
        return fail('FILE_NOT_FOUND', '目标文件夹不存在。');
      }
      if (foundParent.entries.some((entry) => entry.name === name)) {
        return fail('ALREADY_EXISTS', '同名文件已经存在。');
      }
      const node = file(name, '');
      foundParent.entries.push(node);
      return buildEntry(node, parent, '');
    }
    case 'create_folder': {
      const rootTree = roots.get(args.root);
      if (!rootTree) return fail('INVALID_PATH', '未知的工作区。');
      const name = String(args.name || '').trim();
      const parent = args.parent || args.root;
      const foundParent = parent === args.root ? { entries: rootTree.entries } : locate(parent);
      if (!foundParent || (parent !== args.root && !foundParent.node.isDir)) {
        return fail('FILE_NOT_FOUND', '目标文件夹不存在。');
      }
      if (foundParent.entries.some((entry) => entry.name === name)) {
        return fail('ALREADY_EXISTS', '同名文件夹已经存在。');
      }
      const node = dir(name);
      foundParent.entries.push(node);
      return buildEntry(node, parent, '');
    }
    case 'rename_entry': {
      const found = locate(args.path);
      if (!found) return fail('FILE_NOT_FOUND', '目标不存在。');
      const nextName = String(args.newName || args.name || '').trim();
      if (!nextName) return fail('INVALID_NAME', '请填写名称。');
      if (found.entries.some((entry, i) => i !== found.index && entry.name === nextName)) {
        return fail('ALREADY_EXISTS', '同名项目已经存在。');
      }
      found.node.name = nextName;
      return `${found.parent}/${nextName}`;
    }
    case 'move_entry': {
      const found = locate(args.path);
      if (!found) return fail('FILE_NOT_FOUND', '目标不存在。');
      const destination = args.destination;
      if (destination === found.parent) return fail('INVALID_MOVE', '已经在这个文件夹里。');
      let targetEntries;
      if (destination === found.root) {
        targetEntries = roots.get(found.root).entries;
      } else {
        const foundDest = locate(destination);
        if (!foundDest || !foundDest.node.isDir) {
          return fail('INVALID_MOVE', '目标文件夹不存在。');
        }
        targetEntries = foundDest.node.children;
      }
      found.entries.splice(found.index, 1);
      targetEntries.push(found.node);
      return `${destination}/${found.node.name}`;
    }
    case 'trash_entry': {
      const found = locate(args.path);
      if (!found) return fail('FILE_NOT_FOUND', '目标不存在。');
      found.entries.splice(found.index, 1);
      return null;
    }
    case 'read_local_image':
      return fail('IMAGE_NOT_FOUND', '测试没有配置图片。');
    case 'plugin:event|listen':
      return 1;
    case 'plugin:event|unlisten':
    case 'plugin:window|start_dragging':
    case 'plugin:dialog|ask':
      return null;
    default:
      if (command.startsWith('ai_')) return null;
      return null;
  }
};

const invoke = async (command, args = {}) => {
  try {
    return await invokeInner(command, args);
  } catch (error) {
    if (!String(error.message).startsWith('测试没有配置图片')) {
      console.log('[mock-error]', command, error.stack || error);
    }
    throw error;
  }
};

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
  colorScheme: 'light',
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`console: ${message.text()}`);
});

await page.exposeFunction('__mockInvoke', invoke);
await page.addInitScript(
  ({ rootA, rootB }) => {
    let nextCallback = 0;
    const callbacks = new Map();
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command === 'plugin:event|listen' && args?.event === 'workspace-changed') {
          window.__workspaceHandlerId = args.handler;
        }
        return window.__mockInvoke(command, args);
      },
      transformCallback: (callback, once) => {
        const id = ++nextCallback;
        callbacks.set(id, { callback, once });
        return id;
      },
      convertFileSrc: (path) => path,
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    window.__emitWorkspaceChanged = () => {
      const entry = callbacks.get(window.__workspaceHandlerId);
      if (!entry) throw new Error('workspace-changed 监听尚未注册');
      entry.callback({ event: 'workspace-changed', id: 1, payload: { event: 'workspace-changed' } });
    };
    localStorage.setItem(
      'lorune.preferences.v1',
      JSON.stringify({
        theme: 'light',
        fontSize: 17,
        measure: 'comfortable',
        autoSave: true,
        sidebarOpen: true,
        aiOpen: false,
      }),
    );
    localStorage.setItem('lorune.workspaces.v1', JSON.stringify([rootA, rootB]));
    localStorage.setItem(
      'lorune.lastDocument.v1',
      JSON.stringify({ root: rootA, relativePath: '开始.md' }),
    );
  },
  { rootA: ROOT_A, rootB: ROOT_B },
);

const expect = (condition, message) => {
  if (!condition) throw new Error(`断言失败：${message}`);
};
const waitFor = (locator, message, timeout = 12000) =>
  locator.waitFor({ state: 'visible', timeout }).catch((error) => {
    throw new Error(`等待失败：${message}\n${error.message}`);
  });
const groupCount = (name) => page.locator('.group-name').filter({ hasText: name }).count();

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitFor(page.locator('.md-body'), '初始阅读视图');
  await page.waitForTimeout(500);
  expect((await page.locator('.cm-content:visible').count()) === 0, 'Markdown 默认以阅读态打开');
  expect(
    (await page.locator('.view-switch button').nth(1).getAttribute('aria-pressed')) === 'true',
    '默认选中阅读视图',
  );
  await page.locator('.view-switch button').nth(0).click();
  await waitFor(page.locator('.cm-editor .cm-content:visible'), '切换到写作视图');
  expect((await page.locator('.group-name').allTextContents()).length === 2, '应同时显示两个工作区');
  expect((await groupCount('写作空间')) === 1 && (await groupCount('资料库')) === 1, '两个工作区名称');
  expect((await page.locator('.group .group-path').first().textContent())?.includes(ROOT_A), '根路径可见');
  console.log('✓ 两个工作区同时展示，初始文档已打开');

  await page.waitForFunction(() => typeof window.__workspaceHandlerId === 'number');
  roots.get(ROOT_A).entries.push(file('外部新增.md', '# 外部新增\n\n来自模拟文件监听事件。'));
  await page.evaluate(() => window.__emitWorkspaceChanged());
  await waitFor(page.locator('.tree-row', { hasText: '外部新增.md' }), '监听事件触发的树刷新');
  await page.locator('.tree-row', { hasText: '外部新增.md' }).click();
  await waitFor(page.locator('.tab.active .tab-name', { hasText: '外部新增.md' }), '监听事件后打开新文件');
  await waitFor(page.locator('.md-body').filter({ hasText: '来自模拟文件监听事件' }), '新打开的文件默认显示阅读视图');
  expect(
    (await page.locator('.md-body').innerText()).includes('来自模拟文件监听事件'),
    '监听刷新后可读取新文件内容',
  );
  console.log('✓ workspace-changed 事件触发树刷新，新文件可打开');

  await page.getByRole('button', { name: '在 资料库 中新建文件', exact: true }).click();
  await waitFor(page.locator('#new-file-name'), '新建文件对话框');
  await page.locator('#new-file-name').fill('E2E 笔记');
  await page.getByRole('button', { name: '创建并打开' }).click();
  await waitFor(page.locator('.tab.active .tab-name', { hasText: 'E2E 笔记.md' }), '创建后的新标签');
  await waitFor(
    page.locator('.group').filter({ hasText: '资料库' }).locator('.tree-row', { hasText: 'E2E 笔记.md' }),
    '新文件出现在资料库分组',
  );
  await page.locator('.cm-content:visible').click();
  await page.keyboard.type('第一段内容：重命名和移动后仍要保留。');
  await page.waitForTimeout(1600);
  expect(
    (await page.locator('.cm-content:visible').innerText()).includes('第一段内容'),
    '新文件可编辑并自动保存',
  );
  console.log('✓ 在第二个工作区新建 Markdown 并自动打开');

  await page.getByRole('button', { name: '在 写作空间 中新建文件夹', exact: true }).click();
  await waitFor(page.locator('#manage-name'), '新建文件夹对话框');
  await page.locator('#manage-name').fill('E2E归档');
  await page.getByRole('button', { name: '创建文件夹' }).click();
  await page.locator('.manage-card').waitFor({ state: 'detached', timeout: 8000 });
  await waitFor(page.locator('.tree-row', { hasText: 'E2E归档' }), '新文件夹出现在树中');
  console.log('✓ 在第一个工作区创建文件夹');

  await page.getByRole('button', { name: '管理 E2E 笔记.md' }).click();
  await waitFor(page.getByRole('menuitem', { name: /重命名/ }), '文件右键菜单');
  await page.getByRole('menuitem', { name: /重命名/ }).click();
  await waitFor(page.locator('#manage-name'), '重命名对话框');
  await page.locator('#manage-name').fill('E2E 重命名.md');
  await page.getByRole('button', { name: '确认重命名' }).click();
  await waitFor(page.locator('.tab.active .tab-name', { hasText: 'E2E 重命名.md' }), '标签同步重命名');
  await waitFor(page.locator('.tree-row', { hasText: 'E2E 重命名.md' }), '树同步重命名');
  await page.waitForTimeout(400);
  await waitFor(page.locator('.cm-editor .cm-content:visible'), '重命名后编辑器仍然可用');
  expect(
    (await page.locator('.cm-content:visible').innerText()).includes('第一段内容'),
    '重命名后正文保留',
  );
  console.log('✓ 重命名同步保留打开标签与正文');

  await page.getByRole('button', { name: '管理 E2E 重命名.md' }).click();
  await page.getByRole('menuitem', { name: /移动到/ }).click();
  await waitFor(page.locator('#manage-destination'), '移动对话框');
  const options = await page
    .locator('#manage-destination option')
    .evaluateAll((nodes) => nodes.map((node) => ({ value: node.value, label: node.textContent || '' })));
  const target = options.find((option) => option.label.includes('E2E归档'));
  expect(Boolean(target), '目标文件夹 E2E归档 应可选');
  await page.selectOption('#manage-destination', target.value);
  await page.getByRole('button', { name: '确认移动' }).click();
  await page.locator('.manage-card').waitFor({ state: 'detached', timeout: 8000 });
  await page
    .locator('.group')
    .filter({ hasText: '写作空间' })
    .locator('.tree-row', { hasText: 'E2E归档' })
    .click();
  await waitFor(
    page.locator('.group').filter({ hasText: '写作空间' }).locator('.tree-row', { hasText: 'E2E 重命名.md' }),
    '文件出现在写作空间的归档目录中',
  );
  await page.waitForTimeout(400);
  expect((await page.locator('.tab.active .tab-name').textContent())?.includes('E2E 重命名.md'), '移动后标签仍保留');
  expect(
    (await page.locator('.cm-content:visible').innerText()).includes('第一段内容'),
    '移动后正文保留',
  );
  console.log('✓ 跨工作区移动到子文件夹，打开标签保持');

  await page.getByRole('button', { name: '管理 E2E 重命名.md' }).click();
  await page.getByRole('menuitem', { name: /移入废纸篓/ }).click();
  await waitFor(page.locator('.manage-card'), '移入废纸篓确认框');
  expect((await page.locator('.manage-card').textContent())?.includes('E2E 重命名.md'), '确认框包含名称');
  await page.getByRole('button', { name: '移入废纸篓', exact: true }).click();
  await page.locator('.manage-card').waitFor({ state: 'detached', timeout: 8000 });
  await waitFor(page.locator('.tab.active .tab-name', { hasText: '外部新增.md' }), '删除后切回相邻文档');
  await waitFor(page.locator('.md-body').filter({ hasText: '来自模拟文件监听事件' }), '删除后回退到相邻文档的阅读视图');
  expect((await page.locator('.cm-content:visible').count()) === 0, '删除后回退的 Markdown 保持阅读态');
  expect((await page.locator('.tab-name').allTextContents()).every((name) => !name.includes('E2E')), '关闭被删除的标签');
  expect(
    (await page.locator('.tree-row').allTextContents()).every((name) => !name.includes('E2E 重命名')),
    '树中移除被删除项',
  );
  console.log('✓ 移入废纸篓后关闭标签并刷新树');

  expect(errors.length === 0, `浏览器错误: ${errors.join(' | ')}`);
  console.log('\n文件管理 UI E2E 通过（5 组操作，0 个页面错误）。');
} catch (error) {
  console.error('页面诊断：');
  console.error(' tabs:', await page.locator('.tab-name').allTextContents());
  console.error(' toast:', await page.locator('.toast-message').allTextContents());
  console.error(' dialogs:', await page.locator('.new-file-card, .manage-card').allTextContents());
  console.error(' browser errors:', errors);
  throw error;
} finally {
  await browser.close();
}
