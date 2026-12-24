/**
 * lorune 的代码文件示例：语法高亮、代码折叠与 Prettier 整理。
 */
type Note = { title: string; done: boolean };

const notes: Note[] = [
  { title: '打开本地文件夹', done: true },
  { title: '把想法写下来', done: false },
];

export function pendingTitles(items: Note[]): string[] {
  return items
    .filter((item) => !item.done)
    .map((item) => item.title);
}

const steps = [
  '打开一个代码文件',
  '按 Alt+Shift+F 整理格式',
  '点击行号旁的 ▾ 折叠一段代码',
];

console.log(pendingTitles(notes), steps.length);
