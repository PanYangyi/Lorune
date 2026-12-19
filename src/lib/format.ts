export function formatJson(content: string): string {
  try {
    const value: unknown = JSON.parse(content);
    return `${JSON.stringify(value, null, 2)}\n`;
  } catch (error) {
    const detail = error instanceof Error ? error.message : '未知错误';
    throw new Error(`JSON 格式有误：${detail}`);
  }
}

/**
 * Prettier is deliberately loaded only when the user invokes formatting, so
 * its parsers never affect startup or idle memory.
 */
export async function formatMarkdown(content: string): Promise<string> {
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
  return prettier.format(content, {
    parser: 'markdown',
    // Markdown code fences are formatted with Prettier's embedded languages.
    // Load the common ones too, so a `ts`, `css` or HTML fence does not make
    // "format document" fail merely because its parser was not registered.
    plugins: [
      markdownPlugin,
      babelPlugin,
      estreePlugin,
      typescriptPlugin,
      postcssPlugin,
      htmlPlugin,
    ],
    proseWrap: 'preserve',
    tabWidth: 2,
    printWidth: 100,
  });
}
