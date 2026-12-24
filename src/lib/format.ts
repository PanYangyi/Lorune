import { prettierParserForFileName } from './codeLanguages';

export function formatJson(content: string): string {
  try {
    const value: unknown = JSON.parse(content);
    return `${JSON.stringify(value, null, 2)}\n`;
  } catch (error) {
    const detail = error instanceof Error ? error.message : '未知错误';
    throw new Error(`JSON 格式有误：${detail}`);
  }
}

/** Prettier is deliberately loaded only when the user invokes formatting. */
async function loadPrettier() {
  const [
    prettier,
    markdownPlugin,
    babelPlugin,
    estreePlugin,
    typescriptPlugin,
    postcssPlugin,
    htmlPlugin,
  ] = await Promise.all([
    import('prettier/standalone'),
    import('prettier/plugins/markdown'),
    import('prettier/plugins/babel'),
    import('prettier/plugins/estree'),
    import('prettier/plugins/typescript'),
    import('prettier/plugins/postcss'),
    import('prettier/plugins/html'),
  ]);
  return {
    prettier,
    plugins: [
      markdownPlugin,
      babelPlugin,
      estreePlugin,
      typescriptPlugin,
      postcssPlugin,
      htmlPlugin,
    ],
  };
}

const BASE_OPTIONS = { tabWidth: 2, printWidth: 100 } as const;

export async function formatMarkdown(content: string): Promise<string> {
  const { prettier, plugins } = await loadPrettier();
  return prettier.format(content, {
    parser: 'markdown',
    // Markdown code fences are formatted with Prettier's embedded languages.
    // Load the common ones too, so a `ts`, `css` or HTML fence does not make
    // "format document" fail merely because its parser was not registered.
    plugins,
    proseWrap: 'preserve',
    ...BASE_OPTIONS,
  });
}

/**
 * Format a standalone code file with the parser mapped from its extension.
 * Returns null when the language has no Prettier parser wired up.
 */
export async function formatCodeFile(content: string, fileName: string): Promise<string | null> {
  const parser = prettierParserForFileName(fileName);
  if (!parser) return null;
  if (parser === 'sql') {
    // Prettier has no standalone SQL parser. sql-formatter covers the common
    // SQL dialects; MySQL is the best default for this local writer's files.
    const { format } = await import('sql-formatter');
    const formatted = format(content, {
      language: 'mysql',
      keywordCase: 'upper',
      ...BASE_OPTIONS,
    });
    return content.endsWith('\n') && !formatted.endsWith('\n') ? `${formatted}\n` : formatted;
  }
  const { prettier, plugins } = await loadPrettier();
  return prettier.format(content, {
    parser,
    plugins,
    ...BASE_OPTIONS,
  });
}
