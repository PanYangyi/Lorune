import { describe, expect, it } from 'vitest';
import { getOutline, renderMarkdown } from '../src/lib/markdown';
import { escapeHtml } from '../src/lib/highlight';

describe('markdown rendering', () => {
  it('renders headings and emits matching outline ids', () => {
    const result = renderMarkdown('# 第一章\n\n正文\n\n## 第二节\n\n### 细节');
    expect(result.outline).toEqual([
      { id: 'h-0', level: 1, text: '第一章' },
      { id: 'h-1', level: 2, text: '第二节' },
      { id: 'h-2', level: 3, text: '细节' },
    ]);
    expect(result.html).toContain('id="h-0"');
    expect(result.html).toContain('id="h-2"');
  });

  it('keeps code fences separate from headings', () => {
    const result = renderMarkdown('```md\n# not a heading\n```\n\n# real');
    expect(result.outline.map((item) => item.text)).toEqual(['real']);
    expect(result.html).toContain('language-md');
  });

  it('disables raw HTML and strips event handlers in links', () => {
    const result = renderMarkdown('<script>alert(1)</script>\n\n[click](javascript:alert(1))\n\n<img src=x onerror=alert(1)>');
    expect(result.html).not.toMatch(/<(script|img)\b/i);
    expect(result.html).not.toMatch(/href="javascript:/i);
    expect(result.html).toContain('&lt;script&gt;');
    expect(result.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('supports tables, task lists and code', () => {
    const result = renderMarkdown('| a | b |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n- [ ] later\n\n`inline`');
    expect(result.html).toContain('<table>');
    expect(result.html).toContain('task-list-item');
    expect(result.html).toContain('<code>inline</code>');
  });

  it('escapes untrusted code before highlighting', () => {
    expect(escapeHtml('<a href="x">&')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;');
    const result = renderMarkdown('```html\n<script>alert(1)</script>\n```');
    expect(result.html).toContain('class="hljs-tag"');
    expect(result.html).toMatch(/&lt;.*script/);
    expect(result.html).not.toMatch(/<script\b/i);
  });

  it('renders inline and display math with KaTeX', () => {
    const result = renderMarkdown('质能方程 $E = mc^2$。\n\n$$\n\\int_0^1 x^2 dx\n$$');
    expect(result.html).toContain('class="katex"');
    expect(result.html).toContain('katex-display');
    expect(result.html).toContain('annotation');
  });

  it('renders footnotes and their back references', () => {
    const result = renderMarkdown('正文[^note]。\n\n[^note]: 脚注内容。');
    expect(result.html).toContain('footnote-ref');
    expect(result.html).toContain('footnotes');
    expect(result.html).toContain('脚注内容');
    expect(result.html).toContain('footnote-backref');
  });

  it('marks mermaid fences for local diagram rendering', () => {
    const result = renderMarkdown('```mermaid\nflowchart LR\n  A --> B\n```');
    expect(result.hasMermaid).toBe(true);
    expect(result.html).toContain('class="md-mermaid"');
    expect(result.html).toContain('flowchart LR');
    expect(result.html).not.toContain('hljs');
    expect(renderMarkdown('plain text').hasMermaid).toBe(false);
  });

  it('keeps image addresses inert until the local backend resolves them', () => {
    const result = renderMarkdown('![示意图](./images/demo.png "标题")\n\n![remote](https://example.com/a.png)');
    expect(result.html).toContain('data-md-image');
    expect(result.html).toContain('data-src="./images/demo.png"');
    expect(result.html).toContain('data-alt="示意图"');
    expect(result.html).toContain('data-title="标题"');
    expect(result.html).not.toContain('<img');
    expect(result.html).toContain('https://example.com/a.png');
  });
});

describe('outline extraction', () => {
  it('returns plain text for formatted headings', () => {
    const outline = getOutline('# **粗体** 与 `code`\n\n#### 四级');
    expect(outline[0].text).toBe('粗体 与 code');
    expect(outline[1].level).toBe(4);
  });

  it('handles documents without headings', () => {
    expect(getOutline('just a paragraph')).toEqual([]);
  });
});
