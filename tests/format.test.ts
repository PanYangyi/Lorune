import { describe, expect, it } from 'vitest';
import { formatCodeFile, formatJson, formatMarkdown } from '../src/lib/format';
import { countWords } from '../src/lib/utils/text';

describe('formatting helpers', () => {
  it('pretty prints valid JSON', () => {
    expect(formatJson('{"name":"lorune","count":2}')).toBe('{\n  "name": "lorune",\n  "count": 2\n}\n');
  });

  it('reports invalid JSON clearly', () => {
    expect(() => formatJson('{bad')).toThrow(/JSON 格式有误/);
  });

  it('counts CJK characters and Latin words', () => {
    expect(countWords('你好 world hello 世界')).toBe(6);
  });

  it('formats Markdown and embedded TypeScript code fences', async () => {
    const result = await formatMarkdown('# 标题\n\n```ts\nconst value={name:"lorune"};\n```\n');
    expect(result).toContain('const value = { name: "lorune" };');
  });

  it('formats standalone TypeScript with the extension parser', async () => {
    const result = await formatCodeFile('const value={name:"lorune"};', 'demo.ts');
    expect(result).toBe('const value = { name: "lorune" };\n');
  });

  it('formats MySQL-style DDL with sql-formatter', async () => {
    const result = await formatCodeFile(
      'create table notes (id bigint not null, title varchar(100));\n',
      'schema.sql',
    );
    expect(result).toBe('CREATE TABLE notes (id bigint NOT NULL, title varchar(100));\n');
  });

  it('returns null when a code language has no bundled formatter', async () => {
    expect(await formatCodeFile('print("hi")', 'demo.py')).toBeNull();
    expect(await formatCodeFile('plain', 'notes.txt')).toBeNull();
  });
});
