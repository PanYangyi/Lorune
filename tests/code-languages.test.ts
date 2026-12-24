import { describe, expect, it } from 'vitest';
import {
  EDITOR_LANGUAGE_IDS,
  codeLanguageForFileName,
  codeLanguageLabelForFileName,
  prettierParserForFileName,
} from '../src/lib/codeLanguages';

describe('code language metadata', () => {
  it('maps common source extensions to editor languages', () => {
    expect(codeLanguageForFileName('src/app.ts')?.id).toBe('typescript');
    expect(codeLanguageForFileName('Component.TSX')?.id).toBe('tsx');
    expect(codeLanguageForFileName('script.mjs')?.id).toBe('javascript');
    expect(codeLanguageForFileName('query.sql')?.id).toBe('sql');
    expect(codeLanguageForFileName('config.YML')?.id).toBe('yaml');
    expect(codeLanguageForFileName('Dockerfile')?.id).toBe('dockerfile');
    expect(codeLanguageForFileName('README.md')).toBeNull();
    expect(codeLanguageForFileName('archive.txt')).toBeNull();
  });

  it('maps bundled formatters for formattable code files', () => {
    expect(prettierParserForFileName('demo.js')).toBe('babel');
    expect(prettierParserForFileName('demo.tsx')).toBe('typescript');
    expect(prettierParserForFileName('theme.scss')).toBe('scss');
    expect(prettierParserForFileName('index.html')).toBe('html');
    expect(prettierParserForFileName('query.sql')).toBe('sql');
    expect(prettierParserForFileName('notes.md')).toBeNull();
    expect(prettierParserForFileName('main.py')).toBeNull();
  });

  it('gives a readable label to supported and unsupported text files', () => {
    expect(codeLanguageLabelForFileName('main.py')).toBe('Python');
    expect(codeLanguageLabelForFileName('plain.txt')).toBe('文本');
    expect(new Set(EDITOR_LANGUAGE_IDS).size).toBe(EDITOR_LANGUAGE_IDS.length);
  });
});
