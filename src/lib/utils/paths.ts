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
