import { describe, expect, it } from 'vitest';
import { formatJson, formatMarkdown } from '../src/lib/format';
import { countWords } from '../src/lib/utils/text';

describe('formatting helpers', () => {
  it('pretty prints valid JSON', () => {
    expect(formatJson('{"name":"简墨","count":2}')).toBe('{\n  "name": "简墨",\n  "count": 2\n}\n');
  });

  it('reports invalid JSON clearly', () => {
    expect(() => formatJson('{bad')).toThrow(/JSON 格式有误/);
  });

  it('counts CJK characters and Latin words', () => {
    expect(countWords('你好 world hello 世界')).toBe(6);
  });

  it('formats Markdown and embedded TypeScript code fences', async () => {
    const result = await formatMarkdown('# 标题\n\n```ts\nconst value={name:"简墨"};\n```\n');
    expect(result).toContain('const value = { name: "简墨" };');
  });
});
