import type { StorageLike } from './storage';
import { canonicalPairKey, isPairUsed, normalizePairKey } from './types';

export const PERMANENT_USED_PAIRS_KEY = 'masoi_permanent_used_pairs_v1';

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Bỏ qua nếu bị chặn
  }
  return null;
}

/**
 * Đọc danh sách toàn bộ cặp từ đã từng hoàn thành trên thiết bị này (áp dụng chung cho cả Chuyền tay 1 máy & Phòng Online).
 */
export function loadPermanentUsedPairs(
  storage?: StorageLike | null,
): string[] {
  const store = storage === undefined ? getBrowserStorage() : storage;
  if (!store) return [];

  try {
    const raw = store.getItem(PERMANENT_USED_PAIRS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is string =>
        typeof item === 'string' && item.includes('|') && item.length <= 80,
    );
  } catch {
    return [];
  }
}

/**
 * Khóa vĩnh viễn 1 cặp từ trên thiết bị ngay khi kết thúc màn chơi (không bao giờ xuất hiện lại).
 */
export function recordPermanentUsedPair(
  wordA: string,
  wordB: string,
  storage?: StorageLike | null,
): string[] {
  const store = storage === undefined ? getBrowserStorage() : storage;
  const existing = loadPermanentUsedPairs(store);
  if (!wordA.trim() || !wordB.trim()) return existing;

  if (isPairUsed(existing, wordA, wordB)) {
    return existing;
  }

  const next = [...existing, normalizePairKey(wordA, wordB)];
  if (store) {
    try {
      store.setItem(PERMANENT_USED_PAIRS_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua lỗi đầy bộ nhớ
    }
  }
  return next;
}

/**
 * Gộp danh sách usedPairs trong phiên và kho khóa vĩnh viễn trên thiết bị (loại trùng theo khóa chuẩn hóa).
 */
export function mergeUniqueUsedPairs(
  listA: readonly string[],
  listB: readonly string[],
): string[] {
  const seenCanonical = new Set<string>();
  const merged: string[] = [];

  for (const item of [...listA, ...listB]) {
    const parts = item.split('|');
    if (parts.length !== 2) continue;
    const cKey = canonicalPairKey(parts[0], parts[1]);
    if (!parts[0].trim() || !parts[1].trim() || seenCanonical.has(cKey)) {
      continue;
    }
    seenCanonical.add(cKey);
    merged.push(normalizePairKey(parts[0], parts[1]));
  }

  return merged;
}
