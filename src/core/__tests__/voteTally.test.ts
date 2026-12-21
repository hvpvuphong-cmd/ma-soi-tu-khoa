import { describe, expect, it } from 'vitest';
import { createInitialState, gameReducer } from '../gameReducer';
import { BLANK_VOTE_TARGET } from '../types';
import { tallyIndividualVotes } from '../voteTally';

describe('Kiểm phiếu từng thành viên, phiếu trắng 3 phút và hòa phiếu 2 vòng (voteTally)', () => {
  const players = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];

  it('chọn đúng người bị loại khi có duy nhất 1 ứng viên cao phiếu nhất, kể cả có thành viên bỏ phiếu trắng / hết giờ', () => {
    // p5 không bầu trước khi hết 3 phút, p6 chủ động chọn Phiếu trắng
    const res = tallyIndividualVotes({
      votesByVoterId: {
        p1: 'p3',
        p2: 'p3',
        p3: 'p1',
        p4: 'p2',
        p6: BLANK_VOTE_TARGET,
      },
      eligibleVoterIds: players,
      eligibleCandidateIds: players,
      attempt: 1,
    });

    expect(res.status).toBe('ELIMINATE');
    if (res.status === 'ELIMINATE') {
      expect(res.eliminatedId).toBe('p3');
      expect(res.countsByCandidateId.p3).toBe(2);
      expect(res.blankVoteCount).toBe(2);
      expect(res.totalCandidateVotes).toBe(4);
    }
  });

  it('không loại ai (NO_ELIMINATION) khi hết 3 phút mà toàn bộ thành viên đều là phiếu trắng', () => {
    const res = tallyIndividualVotes({
      votesByVoterId: {
        p1: BLANK_VOTE_TARGET,
      },
      eligibleVoterIds: players,
      eligibleCandidateIds: players,
      attempt: 1,
    });

    expect(res.status).toBe('NO_ELIMINATION');
    expect(res.blankVoteCount).toBe(6);
    expect(res.totalCandidateVotes).toBe(0);
  });

  it('mở vòng bầu phụ (RUNOFF) chỉ gồm những người đồng phiếu cao nhất khi hòa ở lượt 1', () => {
    const res = tallyIndividualVotes({
      votesByVoterId: {
        p1: 'p2',
        p2: 'p4',
        p3: 'p2',
        p4: 'p4',
        p5: 'p6',
        p6: BLANK_VOTE_TARGET,
      },
      eligibleVoterIds: players,
      eligibleCandidateIds: players,
      attempt: 1,
    });

    expect(res.status).toBe('RUNOFF');
    if (res.status === 'RUNOFF') {
      expect(res.tiedCandidateIds).toEqual(['p2', 'p4']);
      expect(res.blankVoteCount).toBe(1);
    }
  });

  it('không loại ai (NO_ELIMINATION) và sang vòng kế tiếp nếu vòng bầu phụ lượt 2 vẫn tiếp tục hòa', () => {
    const res = tallyIndividualVotes({
      votesByVoterId: {
        p1: 'p2',
        p2: 'p4',
        p3: 'p2',
        p4: 'p4',
      },
      eligibleVoterIds: players,
      eligibleCandidateIds: ['p2', 'p4'],
      attempt: 2,
    });

    expect(res.status).toBe('NO_ELIMINATION');

    let state = createInitialState();
    state = gameReducer(state, {
      type: 'START_GAME',
      pair: {
        wordA: 'Trà đá',
        wordB: 'Nước mía',
        category: 'Ẩm thực',
        difficulty: 'de',
        hintWhyClose: 'Đồ uống vỉa hè',
      },
    });
    while (state.phase === 'DISTRIBUTING') {
      state = gameReducer(state, { type: 'NEXT_DISTRIBUTE' });
    }
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, { type: 'ADVANCE_PEACEFUL_ROUND' });

    expect(state.phase).toBe('DISCUSSING');
    expect(state.roundNumber).toBe(2);
    expect(state.players.every((p) => p.alive)).toBe(true);
    expect(state.turnQueueIds).toHaveLength(12);
  });
});
