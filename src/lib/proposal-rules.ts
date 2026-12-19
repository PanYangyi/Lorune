import type { AiToolCall, EditOperation } from './types';

export const MAX_TOOL_EDITS = 24;
export const MAX_EDIT_RESULT_CHARS = 2_000_000;

export interface ValidationSuccess {
  ok: true;
  summary: string;
  edits: EditOperation[];
}

export interface ValidationFailure {
  ok: false;
  error: string;
}

/**
 * Validate the model's `propose_edits` tool arguments before anything is
 * allowed to become an approvable proposal. This function is pure and is the
 * first half of the diff-approval safety boundary.
 */
export function validateToolArgs(call: AiToolCall): ValidationSuccess | ValidationFailure {
  if (call.name !== 'propose_edits') {
    return { ok: false, error: `未知工具：${call.name}。本次只允许调用 propose_edits。` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(call.arguments || '');
  } catch {
    return { ok: false, error: '工具参数不是有效的 JSON，请重新调用 propose_edits。' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '工具参数必须是一个包含 summary 和 edits 的对象。' };
  }
  const payload = parsed as Record<string, unknown>;
  if (!Array.isArray(payload.edits) || payload.edits.length === 0) {
    return { ok: false, error: 'edits 必须是非空数组。' };
  }
  if (payload.edits.length > MAX_TOOL_EDITS) {
    return { ok: false, error: `一次最多提交 ${MAX_TOOL_EDITS} 处修改，请合并相邻改动。` };
  }
  const edits: EditOperation[] = [];
  for (let index = 0; index < payload.edits.length; index += 1) {
    const raw = payload.edits[index];
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: `edits[${index}] 不是对象。` };
    }
    const candidate = raw as Record<string, unknown>;
    if (typeof candidate.oldText !== 'string' || typeof candidate.newText !== 'string') {
      return { ok: false, error: `edits[${index}] 需要字符串 oldText 和 newText。` };
    }
    edits.push({ oldText: candidate.oldText, newText: candidate.newText });
  }
  const summary =
    typeof payload.summary === 'string' && payload.summary.trim()
      ? payload.summary.trim().slice(0, 300)
      : '修改文档内容';
  return { ok: true, summary, edits };
}

/**
 * Apply anchored replacements to an immutable base snapshot. Every anchor must
 * be non-empty and unique in the whole base document, and anchors must be
 * supplied in source order without overlap. Nothing is written here: the
 * caller receives the exact future content for diff preview and approval.
 */
export function buildProposalContent(
  baseContent: string,
  edits: EditOperation[],
): { ok: true; resultContent: string } | { ok: false; error: string } {
  const chunks: string[] = [];
  let cursor = 0;
  for (let index = 0; index < edits.length; index += 1) {
    const edit = edits[index];
    if (!edit.oldText) {
      return { ok: false, error: `edits[${index}].oldText 不能为空，请复制一段非空原文作为定位锚点。` };
    }
    const first = baseContent.indexOf(edit.oldText);
    if (first < 0) {
      return {
        ok: false,
        error: `edits[${index}].oldText 在当前文档中找不到。必须逐字复制原文（包括空格、标点和换行）；请检查后重试。`,
      };
    }
    if (baseContent.indexOf(edit.oldText, first + 1) >= 0) {
      return {
        ok: false,
        error: `edits[${index}].oldText 在文档中出现多次。请增加上下文，使 oldText 在全文只出现一次。`,
      };
    }
    if (first < cursor) {
      return {
        ok: false,
        error: `edits[${index}] 的锚点在上一处修改之前或与其重叠。请按原文顺序排列，并确保各修改互不重叠。`,
      };
    }
    chunks.push(baseContent.slice(cursor, first), edit.newText);
    cursor = first + edit.oldText.length;
  }
  chunks.push(baseContent.slice(cursor));
  const resultContent = chunks.join('');
  if (resultContent === baseContent) {
    return { ok: false, error: '修改建议与原文完全相同，请生成有实际变化的修改。' };
  }
  if (resultContent.length > MAX_EDIT_RESULT_CHARS) {
    return { ok: false, error: '修改后的文档过大，无法安全生成建议。请缩小修改范围。' };
  }
  return { ok: true, resultContent };
}
