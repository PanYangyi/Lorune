export function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function fileStem(name: string): string {
  const index = name.lastIndexOf('.');
  if (index <= 0) return name;
  return name.slice(0, index);
}

export function kindLabel(kind: string): string {
  if (kind === 'markdown') return 'Markdown';
  if (kind === 'json') return 'JSON';
  if (kind === 'text') return '文本';
  return '其他';
}

export function hasSupportedExtension(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.mdx')) return true;
  if (lower.endsWith('.json')) return true;
  if (lower.endsWith('.txt')) return true;
  return !lower.includes('.');
}

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx', 'mdown', 'mkd', 'mkdn', 'mdwn']);
const TEXT_EXTENSIONS = new Set([
  'txt', 'text', 'log', 'csv', 'tsv', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf',
  'properties', 'xml', 'html', 'htm', 'svg', 'css', 'scss', 'sass', 'less', 'js', 'mjs',
  'cjs', 'jsx', 'ts', 'tsx', 'py', 'rs', 'go', 'java', 'kt', 'kts', 'c', 'h', 'cc', 'cpp',
  'cxx', 'hpp', 'cs', 'rb', 'php', 'swift', 'mm', 'sh', 'bash', 'zsh', 'fish', 'ps1',
  'bat', 'cmd', 'sql', 'graphql', 'gql', 'vue', 'svelte', 'astro', 'env', 'gitignore',
  'dockerignore', 'editorconfig', 'lock',
]);

/** Mirrors the backend extension mapping so open tabs can change kind on rename. */
export function kindOfFileName(name: string): 'markdown' | 'json' | 'text' | 'other' {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return 'text';
  if (dot === 0) return 'other';
  const extension = lower.slice(dot + 1);
  if (MARKDOWN_EXTENSIONS.has(extension)) return 'markdown';
  if (extension === 'json') return 'json';
  if (TEXT_EXTENSIONS.has(extension)) return 'text';
  return 'other';
}

export function joinPath(root: string, relative: string): string {
  const sep = root.includes('\\') ? '\\' : '/';
  return `${root.replace(/[\\/]+$/, '')}${sep}${relative.replace(/^[\\/]+/, '').split('/').join(sep)}`;
}

/** True when a file path lives directly in a workspace root or one of its subfolders. */
export function isPathInsideRoot(path: string, root: string): boolean {
  const normalize = (value: string): string => value.replace(/[\\/]+$/, '').replace(/\\/g, '/');
  const normalizedPath = normalize(path);
  const normalizedRoot = normalize(root);
  return normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}/`);
}

/** Pick the most specific of several open folders that contains a path. */
export function findContainingRoot<T extends { root: string }>(path: string, roots: readonly T[]): T | null {
  let match: T | null = null;
  for (const candidate of roots) {
    if (isPathInsideRoot(path, candidate.root) && (!match || candidate.root.length > match.root.length)) {
      match = candidate;
    }
  }
  return match;
}
