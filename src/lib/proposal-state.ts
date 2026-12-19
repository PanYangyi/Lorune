import type { Proposal } from './types';

export type ProposalApplyDecision = 'apply' | 'stale' | 'open-conflict' | 'ignore';

/**
 * Decides what a click on "apply" is allowed to do. This is kept pure so the
 * stale/conflict precedence can be tested without mounting the editor state.
 */
export function proposalApplyDecision(
  proposal: Pick<Proposal, 'status' | 'baseContent'> | undefined,
  currentContent: string | undefined,
  hasSaveConflict: boolean,
): ProposalApplyDecision {
  if (!proposal || proposal.status !== 'pending' || currentContent === undefined) {
    return 'ignore';
  }
  if (currentContent !== proposal.baseContent) return 'stale';
  if (hasSaveConflict) return 'open-conflict';
  return 'apply';
}

/**
 * Pending proposals made against an older snapshot become stale after an
 * approved change. A pending proposal whose base already equals the new
 * content is still valid and must remain applicable.
 */
export function stalePendingProposalIds(
  proposals: readonly Proposal[],
  appliedId: string,
  contentAfterApply: string,
): string[] {
  return proposals
    .filter(
      (item) =>
        item.id !== appliedId &&
        item.status === 'pending' &&
        item.baseContent !== contentAfterApply,
    )
    .map((item) => item.id);
}
