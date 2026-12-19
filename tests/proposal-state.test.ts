import { describe, expect, it } from 'vitest';
import {
  proposalApplyDecision,
  stalePendingProposalIds,
} from '../src/lib/proposal-state';
import type { Proposal } from '../src/lib/types';

function proposal(id: string, status: Proposal['status'], baseContent: string): Proposal {
  return {
    id,
    messageId: `message-${id}`,
    summary: '测试提案',
    edits: [{ oldText: baseContent, newText: baseContent ? `${baseContent}!` : '!' }],
    baseContent,
    resultContent: baseContent ? `${baseContent}!` : '!',
    status,
    createdAt: 0,
  };
}

describe('proposal apply decision', () => {
  it('allows only a pending proposal whose base matches the live content', () => {
    expect(proposalApplyDecision(proposal('p', 'pending', '原文'), '原文', false)).toBe('apply');
  });

  it('ignores missing proposals, missing documents and non-pending states', () => {
    expect(proposalApplyDecision(undefined, '原文', false)).toBe('ignore');
    expect(proposalApplyDecision(proposal('p', 'pending', '原文'), undefined, false)).toBe('ignore');
    for (const status of ['applied', 'dismissed', 'stale'] as const) {
      expect(proposalApplyDecision(proposal('p', status, '原文'), '完全不同的内容', false)).toBe(
        'ignore',
      );
    }
  });

  it('detects stale content before asking the user to resolve a save conflict', () => {
    expect(proposalApplyDecision(proposal('p', 'pending', '原文'), '用户刚改过', false)).toBe(
      'stale',
    );
    expect(proposalApplyDecision(proposal('p', 'pending', '原文'), '用户刚改过', true)).toBe(
      'stale',
    );
  });

  it('opens conflict resolution when the base matches but disk has a conflict', () => {
    expect(proposalApplyDecision(proposal('p', 'pending', '原文'), '原文', true)).toBe(
      'open-conflict',
    );
  });

  it('does not block the common case when no conflict is present', () => {
    expect(proposalApplyDecision(proposal('p', 'pending', ''), '', false)).toBe('apply');
  });
});

describe('sibling proposal invalidation after applying', () => {
  it('marks only other pending proposals based on an older snapshot', () => {
    const proposals = [
      proposal('applied', 'pending', '旧文'),
      proposal('old-pending', 'pending', '旧文'),
      proposal('already-applied', 'applied', '旧文'),
      proposal('already-dismissed', 'dismissed', '旧文'),
      proposal('already-stale', 'stale', '旧文'),
      proposal('fresh-pending', 'pending', '新文'),
    ];
    expect(stalePendingProposalIds(proposals, 'applied', '新文')).toEqual(['old-pending']);
  });

  it('returns no IDs when all other pending proposals were built for the new content', () => {
    const proposals = [
      proposal('applied', 'pending', '旧文'),
      proposal('fresh', 'pending', '新文'),
    ];
    expect(stalePendingProposalIds(proposals, 'applied', '新文')).toEqual([]);
  });

  it('does not mutate the proposal list', () => {
    const proposals = [
      proposal('applied', 'pending', '旧文'),
      proposal('older', 'pending', '旧文'),
    ];
    const before = proposals.map((item) => item.status);
    stalePendingProposalIds(proposals, 'applied', '新文');
    expect(proposals.map((item) => item.status)).toEqual(before);
  });
});
