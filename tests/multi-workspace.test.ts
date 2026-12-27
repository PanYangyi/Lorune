import { describe, expect, it } from 'vitest';
import {
  findContainingRoot,
  findFileNodeByPath,
  isPathInsideRoot,
  kindOfFileName,
  parentPathOf,
  sameFilePath,
} from '../src/lib/utils/paths';

describe('multi-folder workspace paths', () => {
  it('owns files in a root and in any of its nested folders', () => {
    expect(isPathInsideRoot('/work/notes/readme.md', '/work/notes')).toBe(true);
    expect(isPathInsideRoot('/work/notes/projects/2027/todo.txt', '/work/notes')).toBe(true);
    expect(isPathInsideRoot('/work/notes/', '/work/notes')).toBe(true);
  });

  it('does not confuse a sibling folder sharing a prefix with the root', () => {
    expect(isPathInsideRoot('/work/notes-archive/a.md', '/work/notes')).toBe(false);
    expect(isPathInsideRoot('/work/note.md', '/work/notes')).toBe(false);
    expect(isPathInsideRoot('/work', '/work/notes')).toBe(false);
  });

  it('normalises Windows separators and trailing slashes', () => {
    expect(isPathInsideRoot('C:\\Users\\me\\notes\\draft.md', 'C:\\Users\\me\\notes')).toBe(true);
    expect(isPathInsideRoot('C:\\Users\\me\\notes-2\\draft.md', 'C:\\Users\\me\\notes')).toBe(false);
    expect(isPathInsideRoot('/work/notes/a.md', '/work/notes///')).toBe(true);
  });

  it('keeps the most specific root when folders are nested', () => {
    const roots = [
      { root: '/work', name: 'work' },
      { root: '/work/notes/projects', name: 'projects' },
      { root: '/work/notes', name: 'notes' },
    ];
    expect(findContainingRoot('/work/notes/projects/a.md', roots)?.name).toBe('projects');
    expect(findContainingRoot('/work/notes/draft.md', roots)?.name).toBe('notes');
    expect(findContainingRoot('/elsewhere/a.md', roots)).toBeNull();
  });

  it('maps renamed files to the same kinds the backend reports', () => {
    expect(kindOfFileName('提纲.md')).toBe('markdown');
    expect(kindOfFileName('data.JSON')).toBe('json');
    expect(kindOfFileName('config.yml')).toBe('text');
    expect(kindOfFileName('README')).toBe('text');
    expect(kindOfFileName('archive.zip')).toBe('other');
  });
});

describe('opening a file handed over by the OS', () => {
  it('compares Windows paths without caring about case, slashes or the canonical prefix', () => {
    expect(sameFilePath('D:\\Notes\\Today.md', 'd:/notes/today.md')).toBe(true);
    expect(sameFilePath('\\\\?\\D:\\Notes\\Today.md', 'D:\\Notes\\Today.md')).toBe(true);
    expect(sameFilePath('D:\\Notes\\Today.md', 'D:\\Notes\\Tomorrow.md')).toBe(false);
  });

  it('finds the parent folder for drive-root, nested and POSIX files', () => {
    expect(parentPathOf('D:\\pyy\\notes\\today.md')).toBe('D:\\pyy\\notes');
    expect(parentPathOf('D:\\today.md')).toBe('D:\\');
    expect(parentPathOf('/work/notes/today.md')).toBe('/work/notes');
    expect(parentPathOf('/today.md')).toBe('/');
    expect(parentPathOf('D:\\')).toBeNull();
  });

  it('finds a nested file node by absolute path across a workspace tree', () => {
    const tree = [
      {
        name: 'docs',
        path: '\\\\?\\D:\\work\\docs',
        isDir: true,
        children: [
          {
            name: 'guides',
            path: '\\\\?\\D:\\work\\docs\\guides',
            isDir: true,
            children: [
              {
                name: 'start.md',
                path: '\\\\?\\D:\\work\\docs\\guides\\start.md',
                isDir: false,
                children: [],
              },
            ],
          },
        ],
      },
    ];
    const found = findFileNodeByPath(tree, 'D:/work/docs/guides/start.md');
    expect(found?.name).toBe('start.md');
    expect(findFileNodeByPath(tree, 'D:\\work\\docs\\other.md')).toBeNull();
  });
});
