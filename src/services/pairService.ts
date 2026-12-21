import fallbackPairsJson from '../assets/fallback_pairs.json';
import { pickRandomItem, type RandomFn } from '../core/gameReducer';
import {
  GAME_THEMES,
  isPairUsed,
  normalizeWord,
  type Difficulty,
  type WordPair,
} from '../core/types';
import {
  loadPermanentUsedPairs,
  mergeUniqueUsedPairs,
} from '../core/usedPairsStorage';
import { resolveApiEndpoint } from './apiOrigin';

export const RANDOM_THEME_OPTION = 'Ngẫu nhiên';

const FALLBACK_PAIRS: readonly WordPair[] = fallbackPairsJson as WordPair[];

export const TOTAL_FALLBACK_PAIRS_COUNT = FALLBACK_PAIRS.length;

export function countRemainingFallbackPairs(
  usedPairs: readonly string[] = [],
  permanentUsedPairs?: readonly string[],
): { remaining: number; total: number } {
  const merged = mergeUniqueUsedPairs(
    usedPairs,
    permanentUsedPairs ?? loadPermanentUsedPairs(),
  );
  const remaining = FALLBACK_PAIRS.filter(
    (p) => !isPairUsed(merged, p.wordA, p.wordB),
  ).length;
  return { remaining, total: FALLBACK_PAIRS.length };
}

export type PairSourceMode =
  | 'ai_ready'
  | 'fetching'
  | 'offline_fallback';

export interface PairServiceSnapshot {
  mode: PairSourceMode;
  lastReason: string | null;
}

type Listener = (snapshot: PairServiceSnapshot) => void;

let currentSnapshot: PairServiceSnapshot = {
  mode:
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'offline_fallback'
      : 'offline_fallback',
  lastReason: null,
};

const listeners = new Set<Listener>();
let inFlightPromise: Promise<WordPair[]> | null = null;
let cooldownUntilMs = 0;

export function resetPairServiceCooldown(): void {
  cooldownUntilMs = 0;
}

function notify(next: PairServiceSnapshot): void {
  currentSnapshot = next;
  for (const fn of listeners) {
    fn(currentSnapshot);
  }
}

export function getPairServiceSnapshot(): PairServiceSnapshot {
  return currentSnapshot;
}

export function subscribePairService(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function isValidClientPair(raw: unknown): raw is WordPair {
  if (typeof raw !== 'object' || raw === null) return false;
  const r = raw as Record<string, unknown>;
  if (typeof r.wordA !== 'string' || typeof r.wordB !== 'string') return false;
  const a = r.wordA.trim();
  const b = r.wordB.trim();
  if (!a || !b || a.length > 28 || b.length > 28) return false;
  if (normalizeWord(a) === normalizeWord(b)) return false;
  return true;
}

function maybeSwapOrientation(pair: WordPair, rng: RandomFn): WordPair {
  if (rng() < 0.5) {
    return { ...pair };
  }
  return {
    ...pair,
    wordA: pair.wordB,
    wordB: pair.wordA,
  };
}

export function countUnusedCachedPairs(
  cachedPairs: readonly WordPair[],
  usedPairs: readonly string[],
  theme?: string,
  difficulty?: Difficulty,
): number {
  return cachedPairs.filter((p) => {
    if (isPairUsed(usedPairs, p.wordA, p.wordB)) return false;
    if (
      theme &&
      theme !== RANDOM_THEME_OPTION &&
      normalizeWord(p.category) !== normalizeWord(theme)
    ) {
      return false;
    }
    if (difficulty && p.difficulty !== difficulty) {
      return false;
    }
    return true;
  }).length;
}

/**
 * Luôn trả cặp từ ngay lập tức (< 1ms, không chặn mạng):
 * 1. Ưu tiên lấy từ cachedPairs chưa nằm trong usedPairs (khớp theme/difficulty trước, rồi nới lỏng).
 * 2. Nếu hết cachedPairs thì rút từ fallback_pairs.json (ưu tiên khớp cả theme & difficulty -> nới dần).
 */
export function selectWordPairInstant(params: {
  cachedPairs: readonly WordPair[];
  usedPairs: readonly string[];
  permanentUsedPairs?: readonly string[];
  theme: string;
  difficulty: Difficulty;
  rng?: RandomFn;
}): { pair: WordPair; source: 'ai_cache' | 'fallback' } {
  const rng = params.rng ?? Math.random;
  const { cachedPairs, theme, difficulty } = params;
  const usedPairs = mergeUniqueUsedPairs(
    params.usedPairs,
    params.permanentUsedPairs ?? loadPermanentUsedPairs(),
  );
  const wantSpecificTheme = theme !== RANDOM_THEME_OPTION;

  const unusedCache = cachedPairs.filter(
    (p) => !isPairUsed(usedPairs, p.wordA, p.wordB),
  );

  if (unusedCache.length > 0) {
    const exactCache = unusedCache.filter(
      (p) =>
        (!wantSpecificTheme ||
          normalizeWord(p.category) === normalizeWord(theme)) &&
        p.difficulty === difficulty,
    );
    if (exactCache.length > 0) {
      return {
        pair: maybeSwapOrientation(exactCache[0], rng),
        source: 'ai_cache',
      };
    }

    const themeCache = wantSpecificTheme
      ? unusedCache.filter(
          (p) => normalizeWord(p.category) === normalizeWord(theme),
        )
      : unusedCache;
    if (themeCache.length > 0) {
      return {
        pair: maybeSwapOrientation(themeCache[0], rng),
        source: 'ai_cache',
      };
    }
  }

  // Rút từ kho 520 cặp dự phòng ngoại tuyến (loại trừ vĩnh viễn mọi cặp đã hoàn thành trên thiết bị)
  const unusedFallback = FALLBACK_PAIRS.filter(
    (p) => !isPairUsed(usedPairs, p.wordA, p.wordB),
  );

  const pool = unusedFallback.length > 0 ? unusedFallback : FALLBACK_PAIRS;

  const tier1 = pool.filter(
    (p) =>
      (!wantSpecificTheme || p.category === theme) &&
      p.difficulty === difficulty,
  );
  if (tier1.length > 0) {
    return {
      pair: maybeSwapOrientation(pickRandomItem(tier1, rng)!, rng),
      source: 'fallback',
    };
  }

  const tier2 = wantSpecificTheme
    ? pool.filter((p) => p.category === theme)
    : [];
  if (tier2.length > 0) {
    return {
      pair: maybeSwapOrientation(pickRandomItem(tier2, rng)!, rng),
      source: 'fallback',
    };
  }

  const tier3 = pool.filter((p) => p.difficulty === difficulty);
  if (tier3.length > 0) {
    return {
      pair: maybeSwapOrientation(pickRandomItem(tier3, rng)!, rng),
      source: 'fallback',
    };
  }

  return {
    pair: maybeSwapOrientation(pickRandomItem(pool, rng)!, rng),
    source: 'fallback',
  };
}

/**
 * Tự gọi nền bổ sung khi số cặp chưa dùng trong cachedPairs < 2.
 * Có khóa chống gọi chồng chéo (in-flight lock) và xử lý êm ái mọi lỗi mạng / 429 / 502 / 503 / 504.
 */
export async function prefetchIfNeeded(params: {
  cachedPairs: readonly WordPair[];
  usedPairs: readonly string[];
  theme: string;
  difficulty: Difficulty;
  onPairsFetched: (pairs: WordPair[]) => void;
}): Promise<WordPair[]> {
  const { cachedPairs, theme, difficulty, onPairsFetched } = params;
  const usedPairs = mergeUniqueUsedPairs(
    params.usedPairs,
    loadPermanentUsedPairs(),
  );

  const matchingUnused = countUnusedCachedPairs(
    cachedPairs,
    usedPairs,
    theme,
    difficulty,
  );
  if (matchingUnused >= 2) {
    notify({ mode: 'ai_ready', lastReason: null });
    return [];
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notify({ mode: 'offline_fallback', lastReason: 'OFFLINE' });
    return [];
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  if (Date.now() < cooldownUntilMs) {
    return [];
  }

  const apiUrl = resolveApiEndpoint('/api/generate-pair');
  if (!apiUrl) {
    notify({ mode: 'offline_fallback', lastReason: 'APK_OFFLINE_MODE' });
    return [];
  }

  const resolvedTheme =
    theme === RANDOM_THEME_OPTION
      ? GAME_THEMES[Math.floor(Math.random() * GAME_THEMES.length)]
      : theme;

  notify({ mode: 'fetching', lastReason: null });

  inFlightPromise = (async (): Promise<WordPair[]> => {
    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          theme: resolvedTheme,
          difficulty,
          excludePairs: usedPairs.slice(-40),
        }),
      });

      if (!response.ok) {
        let reason = `HTTP_${response.status}`;
        try {
          const errJson = (await response.json()) as { reason?: string };
          if (typeof errJson?.reason === 'string') {
            reason = errJson.reason;
          }
        } catch {
          // Bỏ qua lỗi đọc JSON
        }
        cooldownUntilMs =
          Date.now() + (reason === 'MISSING_KEY' ? 60_000 : 15_000);
        notify({ mode: 'offline_fallback', lastReason: reason });
        return [];
      }

      const data = (await response.json()) as {
        source?: string;
        pairs?: unknown[];
        reason?: string;
      };

      if (data.source === 'ai' && Array.isArray(data.pairs)) {
        const validPairs: WordPair[] = [];
        for (const item of data.pairs) {
          if (!isValidClientPair(item)) continue;
          const cleaned: WordPair = {
            wordA: item.wordA.trim(),
            wordB: item.wordB.trim(),
            category:
              typeof item.category === 'string' && item.category.trim()
                ? item.category.trim()
                : resolvedTheme,
            difficulty:
              item.difficulty === 'de' ||
              item.difficulty === 'trung_binh' ||
              item.difficulty === 'kho'
                ? item.difficulty
                : difficulty,
            hintWhyClose:
              typeof item.hintWhyClose === 'string'
                ? item.hintWhyClose.trim()
                : '',
          };
          if (!isPairUsed(usedPairs, cleaned.wordA, cleaned.wordB)) {
            validPairs.push(cleaned);
          }
        }

        if (validPairs.length > 0) {
          onPairsFetched(validPairs);
          notify({ mode: 'ai_ready', lastReason: null });
          return validPairs;
        }
      }

      notify({
        mode: 'offline_fallback',
        lastReason: data.reason ?? 'EMPTY_AI_PAIRS',
      });
      return [];
    } catch {
      cooldownUntilMs = Date.now() + 15_000;
      notify({ mode: 'offline_fallback', lastReason: 'NETWORK_ERROR' });
      return [];
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}
