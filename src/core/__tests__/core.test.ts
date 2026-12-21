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
  buildTwoCycleTurnQueue,
  canonicalPairKey,
  GAME_THEMES,
  normalizeWord,
  type Difficulty,
  type GameState,
  type WordPair,
} from '../types';
import { evaluatePostElimination } from '../winCondition';
import {
  loadPermanentUsedPairs,
  mergeUniqueUsedPairs,
  PERMANENT_USED_PAIRS_KEY,
  recordPermanentUsedPair,
} from '../usedPairsStorage';
import { LOBBY_TRACKS, noteToFreq } from '../../services/lobbyTracks';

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
    expect(
      validateRoleConfig({ civilianCount: 2, wolfCount: 2, whiteCount: 1 }, 5)
        .valid,
    ).toBe(false);
    expect(
      validateRoleConfig({ civilianCount: 3, wolfCount: 1, whiteCount: 0 }, 4)
        .valid,
    ).toBe(false);
    expect(
      validateRoleConfig({ civilianCount: 10, wolfCount: 4, whiteCount: 2 }, 16)
        .valid,
    ).toBe(false);
    expect(
      validateRoleConfig({ civilianCount: 4, wolfCount: 1, whiteCount: 0 }, 5)
        .valid,
    ).toBe(true);
  });
});

describe('Fisher-Yates, hàng đợi 2 lượt mỗi người và ngăn Mũ trắng mở lời vòng 1', () => {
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

  it('chỉ mở Phòng Bình Chọn sau khi tất cả thành viên còn sống hoàn thành đủ 2 lượt nói', () => {
    let state = finishDistributing(buildStartedGame(6, 303));
    expect(state.phase).toBe('DISCUSSING');
    expect(state.turnQueueIds).toHaveLength(12); // 6 người × 2 lượt = 12 lượt nói
    expect(state.turnQueueIds[0]).toBe(state.firstSpeakerId);
    expect(state.turnQueueIds[6]).toBe(state.firstSpeakerId);

    // Chạy qua 11 lượt đầu tiên vẫn ở DISCUSSING
    for (let i = 0; i < 11; i++) {
      state = gameReducer(state, { type: 'ADVANCE_SPEAKER_TURN' });
      expect(state.phase).toBe('DISCUSSING');
      expect(state.turnCursor).toBe(i + 1);
    }

    // Kết thúc lượt thứ 12 (người cuối cùng của hiệp 2) -> Tự động chuyển sang VOTING!
    state = gameReducer(state, { type: 'ADVANCE_SPEAKER_TURN' });
    expect(state.phase).toBe('VOTING');
  });
});

describe('Điều kiện thắng từng phe (bỏ màn Cơ hội lật kèo của Mũ trắng)', () => {
  it('Mũ trắng bị bầu loại ở vòng 1 sẽ bị loại ngay lập tức (không có màn lật kèo) và Dân thắng khi loại nốt Sói', () => {
    let state = finishDistributing(buildStartedGame(5, 101));
    const wolf = state.players.find((p) => p.role === 'wolf')!;
    const white = state.players.find((p) => p.role === 'white')!;

    // Vòng 1 loại Mũ trắng -> Bị loại ngay & công bố vai trò Mũ trắng, ván sang Vòng 2
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: white.id,
      rng: makeSeededRng(1),
    });

    expect(state.phase).toBe('DISCUSSING');
    expect(state.roundNumber).toBe(2);
    expect(state.recentElimination).toEqual({
      playerId: white.id,
      playerName: white.name,
      role: 'white',
      roundNumber: 1,
    });
    expect(state.players.find((p) => p.id === white.id)?.alive).toBe(false);
    expect(state.turnQueueIds).toHaveLength(8); // Còn 4 người sống × 2 lượt = 8 lượt

    state = gameReducer(state, { type: 'ACKNOWLEDGE_ELIMINATION' });
    expect(state.recentElimination).toBeNull();

    // Vòng 2 loại nốt Sói -> Dân thường thắng ngay!
    state = gameReducer(state, { type: 'START_VOTING' });
    state = gameReducer(state, {
      type: 'ELIMINATE_PLAYER',
      playerId: wolf.id,
    });
    expect(state.phase).toBe('RESULT');
    expect(state.winner).toBe('civilian');
    expect(state.usedPairs).toContain('phở bò|bún bò huế');
  });

  it('Phe Sói thắng ngay khi wolfAlive >= civAlive + whiteAlive (với > 2 người còn sống)', () => {
    let state = finishDistributing(buildStartedGame(7, 202));
    const civs = state.players.filter((p) => p.role === 'civilian');

    for (let i = 0; i < 3; i++) {
      state = gameReducer(state, { type: 'START_VOTING' });
      state = gameReducer(state, {
        type: 'ELIMINATE_PLAYER',
        playerId: civs[i].id,
        rng: makeSeededRng(i + 2),
      });
    }

    expect(state.phase).toBe('RESULT');
    expect(state.winner).toBe('wolf');
  });

  it('Mũ trắng giành chiến thắng khi ẩn mình không từ khóa sống sót đến 2 người cuối cùng', () => {
    let state = finishDistributing(buildStartedGame(5, 606));
    const civs = state.players.filter((p) => p.role === 'civilian');

    // Loại lần lượt 3 Dân thường -> chỉ còn 2 người sống sót (1 Sói + 1 Mũ trắng) -> Mũ trắng thắng!
    for (let i = 0; i < 3; i++) {
      state = gameReducer(state, { type: 'START_VOTING' });
      state = gameReducer(state, {
        type: 'ELIMINATE_PLAYER',
        playerId: civs[i].id,
        rng: makeSeededRng(10 + i),
      });
    }

    expect(state.phase).toBe('RESULT');
    expect(state.winner).toBe('white');

    const check = evaluatePostElimination([
      {
        id: 'p1',
        name: 'A',
        role: 'civilian',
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
    ]);
    expect(check).toEqual({
      type: 'WIN',
      winner: 'white',
      winReason: expect.stringContaining('Mũ trắng'),
    });
  });

  it('buildTwoCycleTurnQueue tạo đúng thứ tự vòng tròn 2 hiệp', () => {
    const q = buildTwoCycleTurnQueue(
      [
        { id: 'p1', alive: true },
        { id: 'p2', alive: false },
        { id: 'p3', alive: true },
        { id: 'p4', alive: true },
      ],
      'p3',
    );
    expect(q).toEqual(['p3', 'p4', 'p1', 'p3', 'p4', 'p1']);
  });
});

describe('Lưu trữ localStorage an toàn (masoi_word_state_v1)', () => {
  it('lưu và khôi phục nguyên vẹn trạng thái giữa ván kèm turnQueueIds', () => {
    const store = createMemoryStorage();
    let active = finishDistributing(buildStartedGame(6, 808));
    active = gameReducer(active, { type: 'ADVANCE_SPEAKER_TURN' });
    saveGameState(active, store);

    expect(store.raw.has(STORAGE_KEY)).toBe(true);
    const restored = loadGameState(store);
    expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(restored.phase).toBe('DISCUSSING');
    expect(restored.turnCursor).toBe(1);
    expect(restored.turnQueueIds).toEqual(active.turnQueueIds);
  });

  it('tự phục hồi an toàn về trạng thái đầu khi dữ liệu hỏng hoặc sai schemaVersion', () => {
    const store = createMemoryStorage();
    store.setItem(STORAGE_KEY, '{not-valid-json');
    expect(loadGameState(store).phase).toBe('SETUP');

    store.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...createInitialState(), schemaVersion: 999 }),
    );
    expect(loadGameState(store).phase).toBe('SETUP');
  });
});

describe('Xác thực toàn bộ 520 cặp từ dự phòng (src/assets/fallback_pairs.json)', () => {
  it('có ĐÚNG 520 cặp từ (1.040 từ riêng biệt, 1–4 tiếng, <= 28 ký tự), phân bổ đồng đều 6 chủ đề và 3 độ khó', () => {
    expect(Array.isArray(fallbackPairs)).toBe(true);
    expect(fallbackPairs).toHaveLength(520);

    const seenPairKeys = new Set<string>();
    const seenWords = new Set<string>();
    const themeCounts = new Map<string, number>();
    const diffCounts = new Map<Difficulty, number>();

    for (const pair of fallbackPairs) {
      const a = pair.wordA.trim();
      const b = pair.wordB.trim();
      expect(a.length).toBeGreaterThan(0);
      expect(b.length).toBeGreaterThan(0);
      expect(a.length).toBeLessThanOrEqual(28);
      expect(b.length).toBeLessThanOrEqual(28);

      const syllablesA = a.split(/\s+/).length;
      const syllablesB = b.split(/\s+/).length;
      expect(syllablesA).toBeGreaterThanOrEqual(1);
      expect(syllablesA).toBeLessThanOrEqual(4);
      expect(syllablesB).toBeGreaterThanOrEqual(1);
      expect(syllablesB).toBeLessThanOrEqual(4);

      const normA = normalizeWord(a);
      const normB = normalizeWord(b);
      expect(normA).not.toBe(normB);

      const key = canonicalPairKey(a, b);
      expect(seenPairKeys.has(key)).toBe(false);
      seenPairKeys.add(key);

      expect(seenWords.has(normA)).toBe(false);
      seenWords.add(normA);
      expect(seenWords.has(normB)).toBe(false);
      seenWords.add(normB);

      expect(GAME_THEMES).toContain(pair.category);
      expect(pair.hintWhyClose.trim().length).toBeGreaterThanOrEqual(15);
      themeCounts.set(
        pair.category,
        (themeCounts.get(pair.category) ?? 0) + 1,
      );
      const diff = pair.difficulty as Difficulty;
      diffCounts.set(diff, (diffCounts.get(diff) ?? 0) + 1);
    }

    for (const theme of GAME_THEMES) {
      const count = themeCounts.get(theme) ?? 0;
      expect(count).toBeGreaterThanOrEqual(86);
      expect(count).toBeLessThanOrEqual(87);
    }
    expect(diffCounts.get('de')).toBe(176);
    expect(diffCounts.get('trung_binh')).toBe(172);
    expect(diffCounts.get('kho')).toBe(172);
  });
});

describe('Khóa vĩnh viễn cặp từ trên thiết bị & 8 bản nhạc Sảnh phát ngẫu nhiên', () => {
  it('lưu vĩnh viễn cặp từ đã chơi vào masoi_permanent_used_pairs_v1 và chống ghi trùng kể cả đảo chiều', () => {
    const store = createMemoryStorage();
    expect(loadPermanentUsedPairs(store)).toEqual([]);

    const after1 = recordPermanentUsedPair('Phở bò', 'Bún bò Huế', store);
    expect(after1).toEqual(['phở bò|bún bò huế']);
    expect(store.raw.has(PERMANENT_USED_PAIRS_KEY)).toBe(true);

    // Đảo chiều wordB / wordA vẫn nhận diện đã khóa, không ghi trùng
    const after2 = recordPermanentUsedPair('  Bún Bò Huế ', 'PHỞ BÒ', store);
    expect(after2).toEqual(['phở bò|bún bò huế']);

    const merged = mergeUniqueUsedPairs(
      ['bún bò huế|phở bò', 'trà đá|nước mía'],
      loadPermanentUsedPairs(store),
    );
    expect(merged).toHaveLength(2);

    // Kiểm tra CANCEL_VOTING quay lại DISCUSSING ở chế độ Chuyền tay 1 máy
    let s = finishDistributing(buildStartedGame(5, 77));
    s = gameReducer(s, { type: 'START_VOTING' });
    expect(s.phase).toBe('VOTING');
    s = gameReducer(s, { type: 'CANCEL_VOTING' });
    expect(s.phase).toBe('DISCUSSING');
  });

  it('tích hợp đủ 8 bản nhạc sảnh kinh điển với dữ liệu tần số nốt nhạc hợp lệ', () => {
    expect(LOBBY_TRACKS).toHaveLength(8);
    const expectedKeywords = [
      'Sweden',
      'To Zanarkand',
      'Dearly Beloved',
      'Secunda',
      'Weight of the World',
      'Dirtmouth',
      'Light of Nibel',
      'Dire, Dire Docks',
    ];
    for (const kw of expectedKeywords) {
      expect(LOBBY_TRACKS.some((t) => t.title.includes(kw))).toBe(true);
    }
    for (const track of LOBBY_TRACKS) {
      expect(track.stepMs).toBeGreaterThan(80);
      expect(track.totalSteps).toBeGreaterThan(16);
      expect(track.events.length).toBeGreaterThan(20);
      for (const ev of track.events) {
        const freq = noteToFreq(ev.note);
        expect(freq).toBeGreaterThan(30);
        expect(freq).toBeLessThan(4500);
      }
    }
  });
});
