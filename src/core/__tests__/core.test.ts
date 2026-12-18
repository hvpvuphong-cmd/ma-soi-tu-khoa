import { describe, expect, it } from 'vitest';
import fallbackPairs from '../../assets/fallback_pairs.json';
import {
  createInitialState,
  fisherYatesShuffle,
  gameReducer,
} from '../gameReducer';
import {
  FIXED_ROLE_BALANCE,
  getDefaultRoleCounts,
  validateRoleConfig,
} from '../roleBalance';
import {
  CURRENT_SCHEMA_VERSION,
  loadGameState,
  saveGameState,
  STORAGE_KEY,
  type StorageLike,
} from '../storage';
import {
  canonicalPairKey,
  GAME_THEMES,
  normalizeWord,
  type Difficulty,
  type GameState,
  type WordPair,
} from '../types';
import { evaluatePostElimination } from '../winCondition';

const SAMPLE_PAIR: WordPair = {
  wordA: 'Phở bò',
  wordB: 'Bún bò Huế',
  category: 'Ẩm thực',
  difficulty: 'de',
  hintWhyClose: 'Cùng là món nước ăn sáng với thịt bò.',
};

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function createMemoryStorage(): StorageLike & { raw: Map<string, string> } {
  const raw = new Map<string, string>();
  return {
    raw,
    getItem: (k) => raw.get(k) ?? null,
    setItem: (k, v) => {
      raw.set(k, v);
    },
    removeItem: (k) => {
      raw.delete(k);
    },
  };
}

function buildStartedGame(
  playerCount: number,
  seed = 42,
  preventWhiteFirstSpeaker = true,
): GameState {
  const names = Array.from({ length: playerCount }, (_, i) => `Người ${i + 1}`);
  let state = createInitialState();
  state = gameReducer(state, { type: 'SET_PLAYER_NAMES', names });
  state = gameReducer(state, {
    type: 'UPDATE_CONFIG',
    patch: { preventWhiteFirstSpeaker },
  });
  state = gameReducer(state, {
    type: 'START_GAME',
    pair: SAMPLE_PAIR,
    rng: makeSeededRng(seed),
  });
  return state;
}

function finishDistributing(state: GameState): GameState {
  let next = state;
  while (next.phase === 'DISTRIBUTING') {
    next = gameReducer(next, { type: 'NEXT_DISTRIBUTE' });
  }
  return next;
}

describe('Bảng phân bổ vai trò 5–15 người và ràng buộc cấu hình', () => {
  it('khớp chính xác bảng cân bằng cố định từ 5 đến 15 người trong GEMINI.md', () => {
    const expected: Record<number, [number, number, number]> = {
      5: [3, 1, 1],
      6: [4, 1, 1],
      7: [4, 2, 1],
      8: [5, 2, 1],
      9: [6, 2, 1],
      10: [6, 2, 2],
      11: [7, 2, 2],
      12: [7, 3, 2],
      13: [8, 3, 2],
      14: [9, 3, 2],
      15: [9, 4, 2],
    };

    for (let total = 5; total <= 15; total++) {
      const [civ, wolf, white] = expected[total];
      const counts = getDefaultRoleCounts(total);
      expect(FIXED_ROLE_BALANCE[total]).toEqual({
        civilianCount: civ,
        wolfCount: wolf,
        whiteCount: white,
      });
      expect(counts.civilianCount + counts.wolfCount + counts.whiteCount).toBe(
        total,
      );
      expect(validateRoleConfig(counts, total).valid).toBe(true);

      // Chạy thử khởi tạo ván thật cho từng mốc 5..15
      const started = buildStartedGame(total, total * 17);
      expect(started.phase).toBe('DISTRIBUTING');
      expect(started.players).toHaveLength(total);
      expect(started.players.filter((p) => p.role === 'civilian')).toHaveLength(
        civ,
      );
      expect(started.players.filter((p) => p.role === 'wolf')).toHaveLength(
        wolf,
      );
      expect(started.players.filter((p) => p.role === 'white')).toHaveLength(
        white,
      );
    }
  });

  it('từ chối cấu hình thủ công vi phạm ràng buộc', () => {
    expect(
      validateRoleConfig({ civilianCount: 3, wolfCount: 0, whiteCount: 2 }, 5)
        .valid,
    ).toBe(false);
    expect(
      validateRoleConfig({ civilianCount: 5, wolfCount: 2, whiteCount: -1 }, 6)
        .valid,
    ).toBe(false);
    // Dân phải >= Sói + 1
    expect(
      validateRoleConfig({ civilianCount: 2, wolfCount: 2, whiteCount: 1 }, 5)
        .valid,
    ).toBe(false);
    // Tổng ngoài 5..15
    expect(
      validateRoleConfig({ civilianCount: 3, wolfCount: 1, whiteCount: 0 }, 4)
        .valid,
    ).toBe(false);
    expect(
      validateRoleConfig({ civilianCount: 10, wolfCount: 4, whiteCount: 2 }, 16)
        .valid,
    ).toBe(false);
    // Lệch expectedTotal
    expect(
      validateRoleConfig({ civilianCount: 4, wolfCount: 1, whiteCount: 1 }, 7)
        .valid,
    ).toBe(false);
    // Hợp lệ khi whiteCount = 0 và civilianCount >= wolfCount + 1
    expect(
      validateRoleConfig({ civilianCount: 4, wolfCount: 1, whiteCount: 0 }, 5)
        .valid,
    ).toBe(true);
  });
});

describe('Fisher-Yates và ngăn Mũ trắng mở lời vòng 1', () => {
  it('xáo trộn Fisher-Yates bảo toàn phần tử và không làm đổi mảng gốc', () => {
    const input = ['a', 'b', 'c', 'd', 'e', 'f'];
    const copy = [...input];
    const shuffled = fisherYatesShuffle(input, makeSeededRng(12345));
    expect(input).toEqual(copy);
    expect([...shuffled].sort()).toEqual([...input].sort());
  });

  it('không bao giờ chọn Mũ trắng làm người mở lời vòng 1 khi preventWhiteFirstSpeaker = true', () => {
    for (let total = 5; total <= 15; total++) {
      for (let seed = 1; seed <= 25; seed++) {
        const state = buildStartedGame(total, seed * 97 + total, true);
        const speaker = state.players.find(
          (p) => p.id === state.firstSpeakerId,
        );
        expect(speaker).toBeDefined();
        expect(speaker?.role).not.toBe('white');
      }
    }
  });
});

describe('Điều kiện thắng từng phe và luồng trạng thái đầy đủ', () => {
  it('Phe Dân thường thắng khi toàn bộ Sói và Mũ trắng đã bị loại', () => {
    let state = finishDistributing(buildStartedGame(5, 101));
    const wolf = state.players.find((p) => p.role === 'wolf')!;
    const white = state.players.find((p) => p.role === 'white')!;

    // Vòng 1 loại Sói -> vẫn còn Mũ trắng nên tiếp tục sang vòng 2
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: wolf.id,
      rng: makeSeededRng(1),
    });
    expect(state.phase).toBe('DISCUSSING');
    expect(state.roundNumber).toBe(2);

    // Vòng 2 loại Mũ trắng -> Mũ trắng đoán SAI -> wolfAlive=0 && whiteAlive=0 -> Dân thắng!
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: white.id,
    });
    expect(state.phase).toBe('WHITE_GUESS');
    expect(state.whiteGuessTrigger).toBe('ELIMINATED');

    state = gameReducer(state, {
      type: 'RESOLVE_WHITE_GUESS',
      isCorrect: false,
    });
    expect(state.phase).toBe('RESULT');
    expect(state.winner).toBe('civilian');
    expect(state.usedPairs).toContain('phở bò|bún bò huế');

    // Reset về SETUP giữ nguyên danh sách tên người chơi và usedPairs
    const namesBefore = state.config.playerNames;
    state = gameReducer(state, { type: 'RESET_TO_SETUP' });
    expect(state.phase).toBe('SETUP');
    expect(state.config.playerNames).toEqual(namesBefore);
    expect(state.usedPairs).toContain('phở bò|bún bò huế');
  });

  it('Phe Sói thắng ngay khi wolfAlive >= civAlive + whiteAlive (không phải ca 2 người cuối có Mũ trắng)', () => {
    // 7 người: 4 Dân, 2 Sói, 1 Mũ trắng. Loại 2 Dân -> còn 2 Dân + 1 Mũ trắng (3) vs 2 Sói -> chưa thắng.
    // Loại thêm 1 Dân -> còn 1 Dân + 1 Mũ trắng (2) vs 2 Sói -> wolfAlive (2) >= 2 -> Sói thắng!
    let state = finishDistributing(buildStartedGame(7, 202));
    const civs = state.players.filter((p) => p.role === 'civilian');

    // Vòng 1 loại Dân 1
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: civs[0].id,
      rng: makeSeededRng(2),
    });
    expect(state.phase).toBe('DISCUSSING');
    expect(state.roundNumber).toBe(2);

    // Vòng 2 loại Dân 2
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: civs[1].id,
      rng: makeSeededRng(3),
    });
    expect(state.phase).toBe('DISCUSSING');
    expect(state.roundNumber).toBe(3);

    // Vòng 3 loại Dân 3 -> còn 2 Sói, 1 Dân, 1 Mũ trắng (tổng 4 người, wolfAlive=2 >= 1+1)
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: civs[2].id,
      rng: makeSeededRng(4),
    });
    expect(state.phase).toBe('RESULT');
    expect(state.winner).toBe('wolf');
  });
});

describe('TC-05: Mũ trắng bị loại ngay ở vòng 1', () => {
  it('Nhánh A: Mũ trắng đoán ĐÚNG -> Mũ trắng thắng ngay lập tức', () => {
    let state = finishDistributing(buildStartedGame(6, 505));
    const white = state.players.find((p) => p.role === 'white')!;

    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: white.id,
    });

    expect(state.phase).toBe('WHITE_GUESS');
    expect(state.whiteGuessTrigger).toBe('ELIMINATED');
    expect(state.pendingEliminatedId).toBe(white.id);

    state = gameReducer(state, {
      type: 'RESOLVE_WHITE_GUESS',
      isCorrect: true,
    });

    expect(state.phase).toBe('RESULT');
    expect(state.winner).toBe('white');
  });

  it('Nhánh B: Mũ trắng đoán CHƯA ĐÚNG -> bị loại ở vòng 1, ván đi tiếp sang vòng 2 không lỗi index', () => {
    let state = finishDistributing(buildStartedGame(6, 505));
    const white = state.players.find((p) => p.role === 'white')!;

    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: white.id,
    });
    state = gameReducer(state, {
      type: 'RESOLVE_WHITE_GUESS',
      isCorrect: false,
      rng: makeSeededRng(99),
    });

    expect(state.phase).toBe('DISCUSSING');
    expect(state.roundNumber).toBe(2);
    expect(state.pendingEliminatedId).toBeNull();
    expect(state.whiteGuessTrigger).toBeNull();

    const eliminatedWhite = state.players.find((p) => p.id === white.id)!;
    expect(eliminatedWhite.alive).toBe(false);
    expect(eliminatedWhite.eliminatedRound).toBe(1);

    const nextSpeaker = state.players.find(
      (p) => p.id === state.firstSpeakerId,
    );
    expect(nextSpeaker).toBeDefined();
    expect(nextSpeaker?.alive).toBe(true);
  });
});

describe('TC-06: Còn đúng 2 người cuối có 1 Mũ trắng (FINAL_TWO)', () => {
  it('Ca 1 Sói + 1 Mũ trắng: KHÔNG cho Sói thắng ngay mà chuyển sang WHITE_GUESS (FINAL_TWO)', () => {
    // 5 người: 3 Dân, 1 Sói, 1 Mũ trắng -> loại lần lượt 3 Dân để còn đúng 1 Sói + 1 Mũ trắng
    let state = finishDistributing(buildStartedGame(5, 606));
    const civs = state.players.filter((p) => p.role === 'civilian');
    const white = state.players.find((p) => p.role === 'white')!;

    // Loại Dân 1 (còn 2 Dân, 1 Sói, 1 Mũ trắng)
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: civs[0].id,
      rng: makeSeededRng(11),
    });
    expect(state.phase).toBe('DISCUSSING');

    // Loại Dân 2 (còn 1 Dân, 1 Sói, 1 Mũ trắng)
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: civs[1].id,
      rng: makeSeededRng(12),
    });
    expect(state.phase).toBe('DISCUSSING');

    // Loại Dân 3 -> Còn đúng 1 Sói + 1 Mũ trắng!
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: civs[2].id,
      rng: makeSeededRng(13),
    });

    expect(state.phase).toBe('WHITE_GUESS');
    expect(state.whiteGuessTrigger).toBe('FINAL_TWO');
    expect(state.pendingEliminatedId).toBe(white.id);

    // Nhánh 1: Mũ trắng đoán ĐÚNG -> Mũ trắng thắng
    const winWhite = gameReducer(state, {
      type: 'RESOLVE_WHITE_GUESS',
      isCorrect: true,
    });
    expect(winWhite.phase).toBe('RESULT');
    expect(winWhite.winner).toBe('white');

    // Nhánh 2: Mũ trắng đoán SAI -> Sói còn lại thắng
    const winWolf = gameReducer(state, {
      type: 'RESOLVE_WHITE_GUESS',
      isCorrect: false,
    });
    expect(winWolf.phase).toBe('RESULT');
    expect(winWolf.winner).toBe('wolf');
  });

  it('Ca 1 Dân thường + 1 Mũ trắng: chuyển sang WHITE_GUESS (FINAL_TWO) và xét đúng 2 nhánh', () => {
    // 5 người: 3 Dân, 1 Sói, 1 Mũ trắng -> loại 1 Sói và 2 Dân để còn 1 Dân + 1 Mũ trắng
    let state = finishDistributing(buildStartedGame(5, 707));
    const civs = state.players.filter((p) => p.role === 'civilian');
    const wolf = state.players.find((p) => p.role === 'wolf')!;
    const white = state.players.find((p) => p.role === 'white')!;

    // Loại Sói trước -> vẫn còn Mũ trắng nên chơi tiếp
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: wolf.id,
      rng: makeSeededRng(21),
    });
    expect(state.phase).toBe('DISCUSSING');

    // Loại Dân 1
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: civs[0].id,
      rng: makeSeededRng(22),
    });
    expect(state.phase).toBe('DISCUSSING');

    // Loại Dân 2 -> Còn đúng 1 Dân + 1 Mũ trắng!
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: civs[1].id,
      rng: makeSeededRng(23),
    });

    expect(state.phase).toBe('WHITE_GUESS');
    expect(state.whiteGuessTrigger).toBe('FINAL_TWO');
    expect(state.pendingEliminatedId).toBe(white.id);

    // Đoán ĐÚNG -> Mũ trắng thắng
    const winWhite = gameReducer(state, {
      type: 'RESOLVE_WHITE_GUESS',
      isCorrect: true,
    });
    expect(winWhite.phase).toBe('RESULT');
    expect(winWhite.winner).toBe('white');

    // Đoán SAI -> Dân thường còn lại thắng
    const winCiv = gameReducer(state, {
      type: 'RESOLVE_WHITE_GUESS',
      isCorrect: false,
    });
    expect(winCiv.phase).toBe('RESULT');
    expect(winCiv.winner).toBe('civilian');
  });

  it('evaluatePostElimination ưu tiên bước 4 (FINAL_TWO) trước bước 5 (wolfAlive >= civ + white)', () => {
    const outcome = evaluatePostElimination([
      {
        id: 'p1',
        name: 'A',
        role: 'wolf',
        word: 'X',
        alive: true,
        eliminatedRound: null,
        hasSeenWord: true,
      },
      {
        id: 'p2',
        name: 'B',
        role: 'white',
        word: null,
        alive: true,
        eliminatedRound: null,
        hasSeenWord: true,
      },
      {
        id: 'p3',
        name: 'C',
        role: 'civilian',
        word: 'Y',
        alive: false,
        eliminatedRound: 1,
        hasSeenWord: true,
      },
    ]);
    expect(outcome).toEqual({
      type: 'FINAL_TWO_WHITE_GUESS',
      whitePlayerId: 'p2',
    });
  });
});

describe('Công bố vai trò sau khi bấm Xác nhận loại (recentElimination)', () => {
  it('lưu thông tin người vừa bị loại vào recentElimination và xóa khi bấm Tiếp tục', () => {
    let state = finishDistributing(buildStartedGame(6, 909));
    const target = state.players.find((p) => p.role === 'civilian')!;

    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: target.id,
      rng: makeSeededRng(7),
    });

    expect(state.recentElimination).toEqual({
      playerId: target.id,
      playerName: target.name,
      role: 'civilian',
      roundNumber: 1,
    });

    state = gameReducer(state, { type: 'ACKNOWLEDGE_ELIMINATION' });
    expect(state.recentElimination).toBeNull();
  });
});

describe('Lưu trữ localStorage an toàn (masoi_word_state_v1)', () => {
  it('lưu và khôi phục nguyên vẹn trạng thái giữa ván', () => {
    const store = createMemoryStorage();
    const active = finishDistributing(buildStartedGame(6, 808));
    saveGameState(active, store);

    expect(store.raw.has(STORAGE_KEY)).toBe(true);
    const restored = loadGameState(store);
    expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(restored.phase).toBe('DISCUSSING');
    expect(restored.players).toEqual(active.players);
    expect(restored.roundNumber).toBe(1);
  });

  it('tự phục hồi an toàn về trạng thái đầu khi dữ liệu hỏng hoặc sai schemaVersion', () => {
    const store = createMemoryStorage();

    store.setItem(STORAGE_KEY, '{not-valid-json');
    expect(loadGameState(store).phase).toBe('SETUP');
    expect(store.raw.has(STORAGE_KEY)).toBe(false);

    store.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...createInitialState(), schemaVersion: 999 }),
    );
    expect(loadGameState(store).phase).toBe('SETUP');
    expect(store.raw.has(STORAGE_KEY)).toBe(false);

    // Pha DISCUSSING nhưng rỗng danh sách người chơi -> dữ liệu hỏng
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...createInitialState(), phase: 'DISCUSSING' }),
    );
    expect(loadGameState(store).phase).toBe('SETUP');
  });
});

describe('Xác thực toàn bộ 120 cặp từ dự phòng (src/assets/fallback_pairs.json)', () => {
  it('có ĐÚNG 120 cặp từ hợp lệ, chia đều 6 chủ đề và 3 độ khó, không trùng lặp', () => {
    expect(Array.isArray(fallbackPairs)).toBe(true);
    expect(fallbackPairs).toHaveLength(120);

    const seenPairKeys = new Set<string>();
    const seenWords = new Set<string>();
    const themeCounts = new Map<string, number>();
    const diffCounts = new Map<Difficulty, number>();
    const validDiffs: readonly Difficulty[] = ['de', 'trung_binh', 'kho'];

    for (const [index, pair] of fallbackPairs.entries()) {
      const a = pair.wordA.trim();
      const b = pair.wordB.trim();

      expect(a.length, `Cặp #${index + 1} wordA rỗng`).toBeGreaterThan(0);
      expect(b.length, `Cặp #${index + 1} wordB rỗng`).toBeGreaterThan(0);
      expect(
        a.length,
        `Cặp #${index + 1} wordA "${a}" quá 28 ký tự`,
      ).toBeLessThanOrEqual(28);
      expect(
        b.length,
        `Cặp #${index + 1} wordB "${b}" quá 28 ký tự`,
      ).toBeLessThanOrEqual(28);

      // Kiểm tra 1–4 tiếng
      const syllablesA = a.split(/\s+/).length;
      const syllablesB = b.split(/\s+/).length;
      expect(
        syllablesA,
        `wordA "${a}" phải từ 1–4 tiếng`,
      ).toBeGreaterThanOrEqual(1);
      expect(syllablesA, `wordA "${a}" phải từ 1–4 tiếng`).toBeLessThanOrEqual(
        4,
      );
      expect(
        syllablesB,
        `wordB "${b}" phải từ 1–4 tiếng`,
      ).toBeGreaterThanOrEqual(1);
      expect(syllablesB, `wordB "${b}" phải từ 1–4 tiếng`).toBeLessThanOrEqual(
        4,
      );

      const normA = normalizeWord(a);
      const normB = normalizeWord(b);
      expect(normA, `Cặp #${index + 1} wordA === wordB`).not.toBe(normB);

      const key = canonicalPairKey(a, b);
      expect(
        seenPairKeys.has(key),
        `Trùng cặp từ chuẩn hóa: ${key}`,
      ).toBe(false);
      seenPairKeys.add(key);

      expect(
        seenWords.has(normA),
        `Từ "${a}" bị lặp lại ở nhiều cặp`,
      ).toBe(false);
      seenWords.add(normA);
      expect(
        seenWords.has(normB),
        `Từ "${b}" bị lặp lại ở nhiều cặp`,
      ).toBe(false);
      seenWords.add(normB);

      expect(GAME_THEMES).toContain(pair.category);
      expect(validDiffs).toContain(pair.difficulty as Difficulty);
      expect(pair.hintWhyClose.trim().length).toBeGreaterThan(10);

      themeCounts.set(
        pair.category,
        (themeCounts.get(pair.category) ?? 0) + 1,
      );
      const diff = pair.difficulty as Difficulty;
      diffCounts.set(diff, (diffCounts.get(diff) ?? 0) + 1);
    }

    // Đủ 6 chủ đề, mỗi chủ đề đúng 20 cặp
    for (const theme of GAME_THEMES) {
      expect(themeCounts.get(theme), `Chủ đề "${theme}" phải có 20 cặp`).toBe(
        20,
      );
    }

    // Đủ 3 độ khó, mỗi độ khó đúng 40 cặp
    expect(diffCounts.get('de')).toBe(40);
    expect(diffCounts.get('trung_binh')).toBe(40);
    expect(diffCounts.get('kho')).toBe(40);
  });
});
