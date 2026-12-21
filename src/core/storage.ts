import { createInitialState } from './gameReducer';
import {
  buildTwoCycleTurnQueue,
   type Difficulty,
  type EliminationReveal,
  type GameConfig,
  type GameState,
  type Phase,
  type Player,
  type Role,
  type WordPair,
} from './types';

export const STORAGE_KEY = 'masoi_word_state_v1';
export const CURRENT_SCHEMA_VERSION = 1;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const VALID_PHASES: readonly Phase[] = [
  'SETUP',
  'DISTRIBUTING',
  'DISCUSSING',
  'VOTING',
  'RESULT',
];

const VALID_ROLES: readonly Role[] = ['civilian', 'wolf', 'white'];
const VALID_DIFFICULTIES: readonly Difficulty[] = ['de', 'trung_binh', 'kho'];

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isValidWordPair(val: unknown): val is WordPair {
  if (!isRecord(val)) return false;
  return (
    typeof val.wordA === 'string' &&
    val.wordA.trim().length > 0 &&
    typeof val.wordB === 'string' &&
    val.wordB.trim().length > 0 &&
    typeof val.category === 'string' &&
    VALID_DIFFICULTIES.includes(val.difficulty as Difficulty) &&
    typeof val.hintWhyClose === 'string'
  );
}

function isValidPlayer(val: unknown): val is Player {
  if (!isRecord(val)) return false;
  return (
    typeof val.id === 'string' &&
    typeof val.name === 'string' &&
    VALID_ROLES.includes(val.role as Role) &&
    (val.word === null || typeof val.word === 'string') &&
    typeof val.alive === 'boolean' &&
    (val.eliminatedRound === null || typeof val.eliminatedRound === 'number') &&
    typeof val.hasSeenWord === 'boolean'
  );
}

function isValidEliminationReveal(val: unknown): val is EliminationReveal {
  if (!isRecord(val)) return false;
  return (
    typeof val.playerId === 'string' &&
    typeof val.playerName === 'string' &&
    VALID_ROLES.includes(val.role as Role) &&
    typeof val.roundNumber === 'number'
  );
}

function isValidConfig(val: unknown): val is GameConfig {
  if (!isRecord(val)) return false;
  return (
    Array.isArray(val.playerNames) &&
    val.playerNames.every((n) => typeof n === 'string') &&
    typeof val.civilianCount === 'number' &&
    typeof val.wolfCount === 'number' &&
    typeof val.whiteCount === 'number' &&
    typeof val.theme === 'string' &&
    VALID_DIFFICULTIES.includes(val.difficulty as Difficulty) &&
    typeof val.showRoleToWolfAndCiv === 'boolean' &&
    typeof val.preventWhiteFirstSpeaker === 'boolean'
  );
}

function isValidGameState(val: unknown): val is GameState {
  if (!isRecord(val)) return false;
  if (val.schemaVersion !== CURRENT_SCHEMA_VERSION) return false;
  if (!VALID_PHASES.includes(val.phase as Phase)) return false;
  if (!isValidConfig(val.config)) return false;
  if (!Array.isArray(val.players) || !val.players.every(isValidPlayer)) {
    return false;
  }
  if (val.currentPair !== null && !isValidWordPair(val.currentPair)) {
    return false;
  }
  if (typeof val.distributeIndex !== 'number' || val.distributeIndex < 0) {
    return false;
  }
  if (typeof val.roundNumber !== 'number' || val.roundNumber < 1) {
    return false;
  }
  if (val.firstSpeakerId !== null && typeof val.firstSpeakerId !== 'string') {
    return false;
  }
  if (
    val.recentElimination !== undefined &&
    val.recentElimination !== null &&
    !isValidEliminationReveal(val.recentElimination)
  ) {
    return false;
  }
  if (
    val.roundNotice !== undefined &&
    val.roundNotice !== null &&
    typeof val.roundNotice !== 'string'
  ) {
    return false;
  }
  if (val.winner !== null && !VALID_ROLES.includes(val.winner as Role)) {
    return false;
  }
  if (val.winReason !== null && typeof val.winReason !== 'string') {
    return false;
  }
  if (
    !Array.isArray(val.usedPairs) ||
    !val.usedPairs.every((s) => typeof s === 'string')
  ) {
    return false;
  }
  if (
    !Array.isArray(val.cachedPairs) ||
    !val.cachedPairs.every(isValidWordPair)
  ) {
    return false;
  }

  const phase = val.phase as Phase;
  if (phase !== 'SETUP') {
    if (val.players.length < 5 || !val.currentPair) return false;
    if (
      phase === 'DISTRIBUTING' &&
      val.distributeIndex >= val.players.length
    ) {
      return false;
    }
  }

  return true;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Trình duyệt chặn truy cập localStorage
  }
  return null;
}

export function loadGameState(storage?: StorageLike | null): GameState {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return createInitialState();

  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();

    const parsed: unknown = JSON.parse(raw);
    if (!isValidGameState(parsed)) {
      store.removeItem(STORAGE_KEY);
      return createInitialState();
    }

    const rawQueue = (parsed as Partial<GameState>).turnQueueIds;
    const turnQueueIds =
      Array.isArray(rawQueue) &&
      rawQueue.length > 0 &&
      rawQueue.every((id) => typeof id === 'string')
        ? rawQueue
        : parsed.phase === 'DISCUSSING'
          ? buildTwoCycleTurnQueue(parsed.players, parsed.firstSpeakerId)
          : [];
    const rawCursor = (parsed as Partial<GameState>).turnCursor;
    const turnCursor =
      typeof rawCursor === 'number' &&
      rawCursor >= 0 &&
      rawCursor < Math.max(1, turnQueueIds.length)
        ? rawCursor
        : 0;

    return {
      ...parsed,
      turnQueueIds,
      turnCursor,
      recentElimination: parsed.recentElimination ?? null,
      roundNotice:
        typeof (parsed as Partial<GameState>).roundNotice === 'string'
          ? ((parsed as Partial<GameState>).roundNotice ?? null)
          : null,
      config: {
        ...parsed.config,
        showRoleToWolfAndCiv: false,
        customRoleMode: Boolean(
          (parsed.config as Partial<GameConfig>).customRoleMode,
        ),
      },
    };
  } catch {
    try {
      store.removeItem(STORAGE_KEY);
    } catch {
      // Bỏ qua
    }
    return createInitialState();
  }
}

export function saveGameState(
  state: GameState,
  storage?: StorageLike | null,
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;

  try {
    store.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Bỏ qua
  }
}

export function clearGameState(storage?: StorageLike | null): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;

  try {
    store.removeItem(STORAGE_KEY);
  } catch {
    // Bỏ qua
  }
}
