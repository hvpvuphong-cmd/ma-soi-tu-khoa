import { BLANK_VOTE_TARGET } from './types';

export type VoteAttempt = 1 | 2;

export type VoteTallyOutcome =
  | {
      status: 'ELIMINATE';
      eliminatedId: string;
      countsByCandidateId: Record<string, number>;
      blankVoteCount: number;
      totalCandidateVotes: number;
    }
  | {
      status: 'RUNOFF';
      tiedCandidateIds: string[];
      countsByCandidateId: Record<string, number>;
      blankVoteCount: number;
      totalCandidateVotes: number;
    }
  | {
      status: 'NO_ELIMINATION';
      tiedCandidateIds: string[];
      countsByCandidateId: Record<string, number>;
      blankVoteCount: number;
      totalCandidateVotes: number;
    };

export interface TallyVotesInput {
  votesByVoterId: Readonly<Record<string, string>>;
  eligibleVoterIds: readonly string[];
  eligibleCandidateIds: readonly string[];
  attempt: VoteAttempt;
}

/**
 * Kiểm phiếu bầu từng thành viên (hỗ trợ Phiếu trắng khi hết giờ 3 phút hoặc bỏ phiếu trắng):
 * - Những thành viên trong eligibleVoterIds không có mặt trong votesByVoterId hoặc bầu BLANK_VOTE_TARGET ('ABSTAIN')
 *   được tính là Phiếu trắng (blankVoteCount).
 * - Nếu tất cả đều là phiếu trắng (totalCandidateVotes === 0) -> NO_ELIMINATION (không loại ai vòng đó).
 * - Nếu có duy nhất 1 ứng viên đạt số phiếu cao nhất (> 0) -> ELIMINATE.
 * - Nếu hòa số phiếu cao nhất (> 0) ở lượt 1 -> RUNOFF (chỉ gồm nhóm đồng phiếu cao nhất).
 * - Nếu vẫn hòa ở lượt 2 -> NO_ELIMINATION.
 */
export function tallyIndividualVotes(
  input: TallyVotesInput,
): VoteTallyOutcome {
  const { votesByVoterId, eligibleVoterIds, eligibleCandidateIds, attempt } =
    input;

  const candidateSet = new Set(eligibleCandidateIds);
  const countsByCandidateId: Record<string, number> = {};

  for (const candidateId of eligibleCandidateIds) {
    countsByCandidateId[candidateId] = 0;
  }

  let totalCandidateVotes = 0;
  let blankVoteCount = 0;

  for (const voterId of eligibleVoterIds) {
    const rawTarget = votesByVoterId[voterId];
    if (
      !rawTarget ||
      rawTarget === BLANK_VOTE_TARGET ||
      !candidateSet.has(rawTarget)
    ) {
      blankVoteCount++;
      continue;
    }
    countsByCandidateId[rawTarget] = (countsByCandidateId[rawTarget] ?? 0) + 1;
    totalCandidateVotes++;
  }

  if (eligibleCandidateIds.length === 0 || totalCandidateVotes === 0) {
    return {
      status: 'NO_ELIMINATION',
      tiedCandidateIds: [],
      countsByCandidateId,
      blankVoteCount,
      totalCandidateVotes: 0,
    };
  }

  let maxVotes = 0;
  for (const candidateId of eligibleCandidateIds) {
    const c = countsByCandidateId[candidateId] ?? 0;
    if (c > maxVotes) {
      maxVotes = c;
    }
  }

  const topCandidates = eligibleCandidateIds.filter(
    (id) => (countsByCandidateId[id] ?? 0) === maxVotes,
  );

  if (topCandidates.length === 1) {
    return {
      status: 'ELIMINATE',
      eliminatedId: topCandidates[0],
      countsByCandidateId,
      blankVoteCount,
      totalCandidateVotes,
    };
  }

  if (attempt === 1) {
    return {
      status: 'RUNOFF',
      tiedCandidateIds: topCandidates,
      countsByCandidateId,
      blankVoteCount,
      totalCandidateVotes,
    };
  }

  return {
    status: 'NO_ELIMINATION',
    tiedCandidateIds: topCandidates,
    countsByCandidateId,
    blankVoteCount,
    totalCandidateVotes,
  };
}
