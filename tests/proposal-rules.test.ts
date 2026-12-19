import { describe, expect, it } from 'vitest';
import {
  MAX_TOOL_EDITS,
  buildProposalContent,
  validateToolArgs,
} from '../src/lib/proposal-rules';

function toolCall(args: unknown, name = 'propose_edits') {
  return { id: 'call-1', name, arguments: JSON.stringify(args) };
}

describe('AI propose_edits argument validation', () => {
  it('accepts anchored edits and normalises the summary', () => {
    const result = validateToolArgs(
      toolCall({
        summary: '  调整标题  ',
        edits: [{ oldText: '# 草稿', newText: '# 最终标题' }],
      }),
    );
    expect(result).toEqual({
      ok: true,
      summary: '调整标题',
      edits: [{ oldText: '# 草稿', newText: '# 最终标题' }],
    });
  });

  it('uses a safe default summary and caps an overlong one', () => {
    const missing = validateToolArgs(toolCall({ edits: [{ oldText: 'a', newText: 'b' }] }));
    expect(missing.ok && missing.summary).toBe('修改文档内容');
    const long = validateToolArgs(
      toolCall({ summary: '长'.repeat(400), edits: [{ oldText: 'a', newText: 'b' }] }),
    );
    expect(long.ok && long.summary.length).toBe(300);
  });

  it('only permits propose_edits as a tool', () => {
    const result = validateToolArgs(
      toolCall({ edits: [{ oldText: 'a', newText: 'b' }] }, 'write_file'),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('未知工具');
  });

  it.each([
    ['not json', '{bad'],
    ['non-object arguments', '[]'],
    ['missing edits', '{}'],
    ['empty edits', '{"edits":[]}'],
  ])('rejects malformed tool payload: %s', (_label, raw) => {
    const result = validateToolArgs({ id: 'c', name: 'propose_edits', arguments: raw });
    expect(result.ok).toBe(false);
  });

  it('rejects more edits than the safety cap', () => {
    const edits = Array.from({ length: MAX_TOOL_EDITS + 1 }, (_, index) => ({
      oldText: `原文 ${index}`,
      newText: `新文 ${index}`,
    }));
    const result = validateToolArgs(toolCall({ edits }));
    expect(result.ok).toBe(false);
  });

  it('rejects edit entries without string anchors', () => {
    for (const edits of [
      [null],
      [{}],
      [{ oldText: 'a', newText: 1 }],
      [{ oldText: null, newText: 'b' }],
    ]) {
      expect(validateToolArgs(toolCall({ edits })).ok).toBe(false);
    }
  });

  it('allows an empty newText for deletion and lets the model copy any anchor', () => {
    const result = validateToolArgs(
      toolCall({ edits: [{ oldText: '可以删除', newText: '' }] }),
    );
    expect(result.ok && result.edits[0].newText).toBe('');
  });
});

describe('AI proposal content builder', () => {
  it('applies several ordered, non-overlapping replacements without losing text', () => {
    const base = '# 标题\n\n第一段旧内容。\n\n第二段旧内容。\n';
    const result = buildProposalContent(base, [
      { oldText: '# 标题', newText: '# 新标题' },
      { oldText: '第一段旧内容。', newText: '第一段新内容。' },
      { oldText: '第二段旧内容。', newText: '第二段新内容。' },
    ]);
    expect(result).toEqual({
      ok: true,
      resultContent: '# 新标题\n\n第一段新内容。\n\n第二段新内容。\n',
    });
  });

  it('supports deletion and insertion at adjacent anchors', () => {
    const result = buildProposalContent('A-删除-插入-B', [
      { oldText: '删除', newText: '' },
      { oldText: '插入', newText: '替换' },
    ]);
    expect(result.ok && result.resultContent).toBe('A--替换-B');
  });

  it('rejects an anchor missing from the immutable base snapshot', () => {
    const result = buildProposalContent('原文内容', [{ oldText: '不存在', newText: '修改' }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('找不到');
  });

  it('rejects duplicate anchors to avoid claiming the wrong location', () => {
    const result = buildProposalContent('重复 重复', [{ oldText: '重复', newText: '一次' }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('出现多次');
  });

  it('rejects an empty anchor', () => {
    const result = buildProposalContent('abc', [{ oldText: '', newText: 'x' }]);
    expect(result.ok).toBe(false);
  });

  it('rejects overlapping or out-of-order anchors', () => {
    for (const edits of [
      [
        { oldText: 'abc', newText: 'x' },
        { oldText: 'bc', newText: 'y' },
      ],
      [
        { oldText: 'bc', newText: 'x' },
        { oldText: 'abc', newText: 'y' },
      ],
    ]) {
      const result = buildProposalContent('abc', edits);
      expect(result.ok).toBe(false);
    }
  });

  it('rejects a no-op proposal even when the edit was parsed safely', () => {
    const result = buildProposalContent('保持不变', [{ oldText: '保持不变', newText: '保持不变' }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('完全相同');
  });

  it('rejects results above the two-million-character safety cap', () => {
    const base = `锚点${'x'.repeat(2_000_000)}`;
    const result = buildProposalContent(base, [{ oldText: '锚点', newText: '两次锚点' }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('过大');
  });

  it('does not let a replacement retarget a later edit (anchors always use base content)', () => {
    const result = buildProposalContent('one two', [
      { oldText: 'one', newText: 'two' },
      { oldText: 'two', newText: 'three' },
    ]);
    expect(result.ok && result.resultContent).toBe('two three');
  });
});
