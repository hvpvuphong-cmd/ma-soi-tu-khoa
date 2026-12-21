import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  countRemainingFallbackPairs,
  countUnusedCachedPairs,
  prefetchIfNeeded,
  resetPairServiceCooldown,
  selectWordPairInstant,
  TOTAL_FALLBACK_PAIRS_COUNT,
} from '../../services/pairService';
import { canonicalPairKey, type WordPair } from '../types';

afterEach(() => {
  resetPairServiceCooldown();
  vi.restoreAllMocks();
});

describe('pairService: chọn từ tức thì và nạp nền êm ái', () => {
  it('trả cặp từ ngay lập tức từ cachedPairs trước, hết thì rút từ fallback_pairs.json', () => {
    const aiPair: WordPair = {
      wordA: 'Bánh tráng trộn',
      wordB: 'Bánh tráng nướng',
      category: 'Ẩm thực',
      difficulty: 'de',
      hintWhyClose: 'Đồ ăn vặt vỉa hè làm từ bánh tráng.',
    };

    const res1 = selectWordPairInstant({
      cachedPairs: [aiPair],
      usedPairs: [],
      theme: 'Ẩm thực',
      difficulty: 'de',
      rng: () => 0.1,
    });
    expect(res1.source).toBe('ai_cache');
    expect([res1.pair.wordA, res1.pair.wordB]).toContain('Bánh tráng trộn');

    // Khi aiPair đã nằm trong usedPairs -> tự rút từ fallback_pairs.json
    const res2 = selectWordPairInstant({
      cachedPairs: [aiPair],
      usedPairs: ['bánh tráng trộn|bánh tráng nướng'],
      theme: 'Ẩm thực',
      difficulty: 'de',
      rng: () => 0.1,
    });
    expect(res2.source).toBe('fallback');
    expect(res2.pair.category).toBe('Ẩm thực');
    expect(res2.pair.difficulty).toBe('de');
  });

  it('xử lý êm ái khi gặp HTTP 429 RATE_LIMIT mà không ném lỗi', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({
          source: 'fallback',
          pairs: [],
          reason: 'RATE_LIMIT',
        }),
      }),
    );

    const fetched: WordPair[] = [];
    const result = await prefetchIfNeeded({
      cachedPairs: [],
      usedPairs: [],
      theme: 'Ẩm thực',
      difficulty: 'trung_binh',
      onPairsFetched: (p) => fetched.push(...p),
    });

    expect(result).toEqual([]);
    expect(fetched).toEqual([]);
  });

  it('không gọi chồng chéo (in-flight lock) và không gọi khi cachedPairs >= 2', async () => {
    const samplePairs: WordPair[] = [
      {
        wordA: 'Từ 1A',
        wordB: 'Từ 1B',
        category: 'Công sở',
        difficulty: 'de',
        hintWhyClose: 'Gợi ý 1',
      },
      {
        wordA: 'Từ 2A',
        wordB: 'Từ 2B',
        category: 'Công sở',
        difficulty: 'de',
        hintWhyClose: 'Gợi ý 2',
      },
    ];

    const mockFetch = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                ok: true,
                status: 200,
                json: async () => ({ source: 'ai', pairs: samplePairs }),
              }),
            30,
          ),
        ),
    );
    vi.stubGlobal('fetch', mockFetch);

    // Đã có >= 2 cặp chưa dùng -> không gọi fetch
    expect(
      countUnusedCachedPairs(samplePairs, [], 'Công sở', 'de'),
    ).toBe(2);
    await prefetchIfNeeded({
      cachedPairs: samplePairs,
      usedPairs: [],
      theme: 'Công sở',
      difficulty: 'de',
      onPairsFetched: () => {},
    });
    expect(mockFetch).not.toHaveBeenCalled();

    // Khi kho rỗng, gọi song song 2 lần chỉ phát sinh đúng 1 request
    const [r1, r2] = await Promise.all([
      prefetchIfNeeded({
        cachedPairs: [],
        usedPairs: [],
        theme: 'Công sở',
        difficulty: 'de',
        onPairsFetched: () => {},
      }),
      prefetchIfNeeded({
        cachedPairs: [],
        usedPairs: [],
        theme: 'Công sở',
        difficulty: 'de',
        onPairsFetched: () => {},
      }),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(r1).toHaveLength(2);
    expect(r2).toHaveLength(2);
  });

  it('loại trừ vĩnh viễn các cặp từ trong permanentUsedPairs khỏi cả kho AI và kho 520 cặp trên máy', () => {
    expect(TOTAL_FALLBACK_PAIRS_COUNT).toBe(520);
    const stats0 = countRemainingFallbackPairs([], []);
    expect(stats0).toEqual({ remaining: 520, total: 520 });

    const statsAfter2 = countRemainingFallbackPairs(
      ['phở bò|bún bò huế'],
      ['bún bò huế|phở bò', 'áo mưa|ô cầm tay'],
    );
    expect(statsAfter2).toEqual({ remaining: 518, total: 520 });

    const aiLocked: WordPair = {
      wordA: 'Phở bò',
      wordB: 'Bún bò Huế',
      category: 'Ẩm thực',
      difficulty: 'de',
      hintWhyClose: 'Cùng món nước ăn sáng.',
    };

    for (let i = 0; i < 30; i++) {
      const picked = selectWordPairInstant({
        cachedPairs: [aiLocked],
        usedPairs: [],
        permanentUsedPairs: ['bún bò huế|phở bò'],
        theme: 'Ẩm thực',
        difficulty: 'de',
      });
      expect(
        canonicalPairKey(picked.pair.wordA, picked.pair.wordB),
      ).not.toBe(canonicalPairKey('Phở bò', 'Bún bò Huế'));
    }
  });
});
