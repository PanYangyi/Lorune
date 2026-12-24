/**
 * File-extension driven language metadata for the editor and formatting.
 *
 * Keep this module free of CodeMirror / Prettier imports so both the lazy
 * editor chunk and the unit tests can use it cheaply. `parser` names map to
 * the formatter used for that language: Prettier's standalone parsers, or
 * the bundled sql-formatter for SQL files.
 */
export type EditorLanguageId =
  | 'javascript'
  | 'jsx'
  | 'typescript'
  | 'tsx'
  | 'html'
  | 'css'
  | 'python'
  | 'java'
  | 'cpp'
  | 'csharp'
  | 'rust'
  | 'go'
  | 'sql'
  | 'yaml'
  | 'xml'
  | 'php'
  | 'shell'
  | 'ruby'
  | 'lua'
  | 'powershell'
  | 'swift'
  | 'dart'
  | 'kotlin'
  | 'scala'
  | 'haskell'
  | 'perl'
  | 'r'
  | 'toml'
  | 'properties'
  | 'dockerfile';

export interface CodeLanguageInfo {
  id: EditorLanguageId;
  label: string;
  /** Prettier parser name, when this format can be auto-formatted. */
  parser: string | null;
}

interface LanguageSpec {
  id: EditorLanguageId;
  label: string;
  parser?: string;
}

const EXTENSION_LANGUAGES: Record<string, LanguageSpec> = {
  js: { id: 'javascript', label: 'JavaScript', parser: 'babel' },
  mjs: { id: 'javascript', label: 'JavaScript', parser: 'babel' },
  cjs: { id: 'javascript', label: 'JavaScript', parser: 'babel' },
  jsx: { id: 'jsx', label: 'JSX', parser: 'babel' },
  ts: { id: 'typescript', label: 'TypeScript', parser: 'typescript' },
  mts: { id: 'typescript', label: 'TypeScript', parser: 'typescript' },
  cts: { id: 'typescript', label: 'TypeScript', parser: 'typescript' },
  tsx: { id: 'tsx', label: 'TSX', parser: 'typescript' },
  html: { id: 'html', label: 'HTML', parser: 'html' },
  htm: { id: 'html', label: 'HTML', parser: 'html' },
  vue: { id: 'html', label: 'Vue', parser: 'vue' },
  svelte: { id: 'html', label: 'Svelte' },
  astro: { id: 'html', label: 'Astro' },
  css: { id: 'css', label: 'CSS', parser: 'css' },
  scss: { id: 'css', label: 'SCSS', parser: 'scss' },
  sass: { id: 'css', label: 'Sass', parser: 'scss' },
  less: { id: 'css', label: 'Less', parser: 'less' },
  py: { id: 'python', label: 'Python' },
  pyw: { id: 'python', label: 'Python' },
  java: { id: 'java', label: 'Java' },
  c: { id: 'cpp', label: 'C' },
  h: { id: 'cpp', label: 'C/C++ 头文件' },
  cc: { id: 'cpp', label: 'C++' },
  cpp: { id: 'cpp', label: 'C++' },
  cxx: { id: 'cpp', label: 'C++' },
  hh: { id: 'cpp', label: 'C++ 头文件' },
  hpp: { id: 'cpp', label: 'C++ 头文件' },
  cs: { id: 'csharp', label: 'C#' },
  rs: { id: 'rust', label: 'Rust' },
  go: { id: 'go', label: 'Go' },
  sql: { id: 'sql', label: 'SQL', parser: 'sql' },
  yaml: { id: 'yaml', label: 'YAML' },
  yml: { id: 'yaml', label: 'YAML' },
  xml: { id: 'xml', label: 'XML' },
  svg: { id: 'xml', label: 'SVG' },
  php: { id: 'php', label: 'PHP' },
  sh: { id: 'shell', label: 'Shell' },
  bash: { id: 'shell', label: 'Bash' },
  zsh: { id: 'shell', label: 'Zsh' },
  fish: { id: 'shell', label: 'Fish' },
  rb: { id: 'ruby', label: 'Ruby' },
  lua: { id: 'lua', label: 'Lua' },
  ps1: { id: 'powershell', label: 'PowerShell' },
  swift: { id: 'swift', label: 'Swift' },
  dart: { id: 'dart', label: 'Dart' },
  kt: { id: 'kotlin', label: 'Kotlin' },
  kts: { id: 'kotlin', label: 'Kotlin' },
  scala: { id: 'scala', label: 'Scala' },
  hs: { id: 'haskell', label: 'Haskell' },
  pl: { id: 'perl', label: 'Perl' },
  r: { id: 'r', label: 'R' },
  toml: { id: 'toml', label: 'TOML' },
  ini: { id: 'properties', label: 'INI' },
  cfg: { id: 'properties', label: '配置' },
  conf: { id: 'properties', label: '配置' },
  properties: { id: 'properties', label: 'Properties' },
};

const FILENAME_LANGUAGES: Record<string, LanguageSpec> = {
  dockerfile: { id: 'dockerfile', label: 'Dockerfile' },
  containerfile: { id: 'dockerfile', label: 'Containerfile' },
};

function extensionOf(name: string): string {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? name;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function codeLanguageForFileName(name: string): CodeLanguageInfo | null {
  const base = name.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
  const spec = FILENAME_LANGUAGES[base] ?? EXTENSION_LANGUAGES[extensionOf(base)];
  if (!spec) return null;
  return { id: spec.id, label: spec.label, parser: spec.parser ?? null };
}

/** Prettier parser for a code file, or null when automatic formatting is unavailable. */
export function prettierParserForFileName(name: string): string | null {
  return codeLanguageForFileName(name)?.parser ?? null;
}

export function codeLanguageLabelForFileName(name: string): string {
  return codeLanguageForFileName(name)?.label ?? '文本';
}

/** Languages whose editor highlighting/folding is wired up in LoruneEditor.svelte. */
export const EDITOR_LANGUAGE_IDS: readonly EditorLanguageId[] = [
  'javascript',
  'jsx',
  'typescript',
  'tsx',
  'html',
  'css',
  'python',
  'java',
  'cpp',
  'csharp',
  'rust',
  'go',
  'sql',
  'yaml',
  'xml',
  'php',
  'shell',
  'ruby',
  'lua',
  'powershell',
  'swift',
  'dart',
  'kotlin',
  'scala',
  'haskell',
  'perl',
  'r',
  'toml',
  'properties',
  'dockerfile',
];
