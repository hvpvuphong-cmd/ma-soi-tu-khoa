import { getDefaultRoleCounts, validateRoleConfig } from './roleBalance';
import {
  buildTwoCycleTurnQueue,
  GAME_THEMES,
  isPairUsed,
  normalizePairKey,
  type GameConfig,
  type GameState,
  type Player,
  type Role,
  type WordPair,
} from './types';
import { evaluatePostElimination } from './winCondition';

export type RandomFn = () => number;

export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: RandomFn = Math.random,
): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  return result;
}

export function pickRandomItem<T>(
  items: readonly T[],
  rng: RandomFn = Math.random,
): T | null {
  if (items.length === 0) return null;
  const idx = Math.floor(rng() * items.length);
  return items[Math.min(items.length - 1, Math.max(0, idx))];
}

const DEFAULT_NAMES = ['Minh', 'Lan', 'Tuấn', 'Hương', 'Nam', 'Vy'];

export function createInitialConfig(): GameConfig {
  const defaults = getDefaultRoleCounts(DEFAULT_NAMES.length);
  return {
    playerNames: [...DEFAULT_NAMES],
    civilianCount: defaults.civilianCount,
    wolfCount: defaults.wolfCount,
    whiteCount: defaults.whiteCount,
    theme: GAME_THEMES[0],
    difficulty: 'trung_binh',
    showRoleToWolfAndCiv: false,
    preventWhiteFirstSpeaker: true,
    customRoleMode: false,
  };
}

export function createInitialState(): GameState {
  return {
    schemaVersion: 1,
    phase: 'SETUP',
    config: createInitialConfig(),
    players: [],
    currentPair: null,
    distributeIndex: 0,
    roundNumber: 1,
    firstSpeakerId: null,
    turnQueueIds: [],
    turnCursor: 0,
    recentElimination: null,
    roundNotice: null,
    winner: null,
    winReason: null,
    usedPairs: [],
    cachedPairs: [],
  };
}

export type GameAction =
  | { type: 'UPDATE_CONFIG'; patch: Partial<GameConfig> }
  | { type: 'SET_PLAYER_NAMES'; names: string[] }
  | { type: 'APPEND_CACHED_PAIRS'; pairs: WordPair[] }
  | { type: 'START_GAME'; pair: WordPair; rng?: RandomFn }
  | { type: 'MARK_WORD_SEEN' }
  | { type: 'NEXT_DISTRIBUTE' }
  | { type: 'ADVANCE_SPEAKER_TURN' }
  | { type: 'START_VOTING' }
  | { type: 'CANCEL_VOTING' }
  | { type: 'ELIMINATE_PLAYER'; playerId: string; rng?: RandomFn }
  | { type: 'ADVANCE_PEACEFUL_ROUND'; notice?: string; rng?: RandomFn }
  | { type: 'ACKNOWLEDGE_ELIMINATION' }
  | { type: 'RECORD_USED_PAIR' }
  | { type: 'RESET_TO_SETUP' };

function appendPairToUsed(
  usedPairs: readonly string[],
  pair: WordPair | null,
): string[] {
  if (!pair) return [...usedPairs];
  if (isPairUsed(usedPairs, pair.wordA, pair.wordB)) {
    return [...usedPairs];
  }
  return [...usedPairs, normalizePairKey(pair.wordA, pair.wordB)];
}

function filterUnusedCachedPairs(
  cachedPairs: readonly WordPair[],
  usedPairs: readonly string[],
): WordPair[] {
  return cachedPairs.filter((p) => !isPairUsed(usedPairs, p.wordA, p.wordB));
}

function buildResultTransition(
  state: GameState,
  players: Player[],
  winner: Role,
  winReason: string,
): GameState {
  const nextUsed = appendPairToUsed(state.usedPairs, state.currentPair);
  return {
    ...state,
    phase: 'RESULT',
    players,
    turnQueueIds: [],
    turnCursor: 0,
    winner,
    winReason,
    usedPairs: nextUsed,
    cachedPairs: filterUnusedCachedPairs(state.cachedPairs, nextUsed),
  };
}

function applyPostElimination(
  state: GameState,
  updatedPlayers: Player[],
  rng: RandomFn,
): GameState {
  const outcome = evaluatePostElimination(updatedPlayers);

  if (outcome.type === 'WIN') {
    return buildResultTransition(
      state,
      updatedPlayers,
      outcome.winner,
      outcome.winReason,
    );
  }

  const alivePlayers = updatedPlayers.filter((p) => p.alive);
  const nextSpeaker = pickRandomItem(alivePlayers, rng);
  const nextFirstId = nextSpeaker ? nextSpeaker.id : null;
  const nextQueue = buildTwoCycleTurnQueue(updatedPlayers, nextFirstId);

  return {
    ...state,
    phase: 'DISCUSSING',
    players: updatedPlayers,
    roundNumber: state.roundNumber + 1,
    firstSpeakerId: nextFirstId,
    turnQueueIds: nextQueue,
    turnCursor: 0,
  };
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'SET_PLAYER_NAMES': {
      const names = action.names;
      const total = names.length;
      let nextConfig: GameConfig = {
        ...state.config,
        playerNames: names,
      };
      if (total >= 5 && total <= 15 && !nextConfig.customRoleMode) {
        const balanced = getDefaultRoleCounts(total);
        nextConfig = { ...nextConfig, ...balanced };
      } else if (total >= 5 && total <= 15 && nextConfig.customRoleMode) {
        const newCiv = total - nextConfig.wolfCount - nextConfig.whiteCount;
        if (newCiv >= nextConfig.wolfCount + 1) {
          nextConfig = { ...nextConfig, civilianCount: newCiv };
        } else {
          const balanced = getDefaultRoleCounts(total);
          nextConfig = { ...nextConfig, ...balanced };
        }
      }
      return { ...state, config: nextConfig };
    }

    case 'UPDATE_CONFIG': {
      const merged: GameConfig = {
        ...state.config,
        ...action.patch,
      };
      const total = merged.playerNames.length;
      if (
        action.patch.customRoleMode === false &&
        total >= 5 &&
        total <= 15
      ) {
        const balanced = getDefaultRoleCounts(total);
        merged.civilianCount = balanced.civilianCount;
        merged.wolfCount = balanced.wolfCount;
        merged.whiteCount = balanced.whiteCount;
      }
      return { ...state, config: merged };
    }

    case 'APPEND_CACHED_PAIRS': {
      const existing = [...state.cachedPairs];
      for (const pair of action.pairs) {
        if (isPairUsed(state.usedPairs, pair.wordA, pair.wordB)) continue;
        const alreadyQueued = existing.some((p) =>
          isPairUsed([normalizePairKey(p.wordA, p.wordB)], pair.wordA, pair.wordB),
        );
        if (!alreadyQueued) {
          existing.push(pair);
        }
      }
      return { ...state, cachedPairs: existing };
    }

    case 'START_GAME': {
      const rng = action.rng ?? Math.random;
      const { config } = state;
      const total = config.playerNames.length;
      const validation = validateRoleConfig(
        {
          civilianCount: config.civilianCount,
          wolfCount: config.wolfCount,
          whiteCount: config.whiteCount,
        },
        total,
      );
      if (!validation.valid) return state;

      const rolePool: Role[] = [
        ...Array<Role>(config.civilianCount).fill('civilian'),
        ...Array<Role>(config.wolfCount).fill('wolf'),
        ...Array<Role>(config.whiteCount).fill('white'),
      ];
      const shuffledRoles = fisherYatesShuffle(rolePool, rng);

      const players: Player[] = config.playerNames.map((rawName, idx) => {
        const trimmed = rawName.trim();
        const name = trimmed.length > 0 ? trimmed : `Người chơi ${idx + 1}`;
        const role = shuffledRoles[idx];
        const word =
          role === 'civilian'
            ? action.pair.wordA
            : role === 'wolf'
              ? action.pair.wordB
              : null;

        return {
          id: `p_${idx + 1}`,
          name,
          role,
          word,
          alive: true,
          eliminatedRound: null,
          hasSeenWord: false,
        };
      });

      const speakerCandidates = config.preventWhiteFirstSpeaker
        ? players.filter((p) => p.role !== 'white')
        : players;
      const firstSpeaker = pickRandomItem(
        speakerCandidates.length > 0 ? speakerCandidates : players,
        rng,
      );
      const firstSpeakerId = firstSpeaker ? firstSpeaker.id : players[0].id;

      const pairKey = normalizePairKey(action.pair.wordA, action.pair.wordB);
      const remainingCache = state.cachedPairs.filter(
        (p) => !isPairUsed([pairKey], p.wordA, p.wordB),
      );

      return {
        ...state,
        phase: 'DISTRIBUTING',
        players,
        currentPair: action.pair,
        distributeIndex: 0,
        roundNumber: 1,
        firstSpeakerId,
        turnQueueIds: buildTwoCycleTurnQueue(players, firstSpeakerId),
        turnCursor: 0,
        recentElimination: null,
        roundNotice: null,
        winner: null,
        winReason: null,
        cachedPairs: remainingCache,
      };
    }

    case 'MARK_WORD_SEEN': {
      if (state.phase !== 'DISTRIBUTING') return state;
      const current = state.players[state.distributeIndex];
      if (!current || current.hasSeenWord) return state;

      const updatedPlayers = state.players.map((p, idx) =>
        idx === state.distributeIndex ? { ...p, hasSeenWord: true } : p,
      );
      return { ...state, players: updatedPlayers };
    }

    case 'NEXT_DISTRIBUTE': {
      if (state.phase !== 'DISTRIBUTING') return state;
      const updatedPlayers = state.players.map((p, idx) =>
        idx === state.distributeIndex ? { ...p, hasSeenWord: true } : p,
      );

      if (state.distributeIndex + 1 < updatedPlayers.length) {
        return {
          ...state,
          players: updatedPlayers,
          distributeIndex: state.distributeIndex + 1,
        };
      }

      return {
        ...state,
        phase: 'DISCUSSING',
        players: updatedPlayers,
        turnQueueIds: buildTwoCycleTurnQueue(
          updatedPlayers,
          state.firstSpeakerId,
        ),
        turnCursor: 0,
      };
    }

    case 'ADVANCE_SPEAKER_TURN': {
      if (state.phase !== 'DISCUSSING') return state;
      const queue =
        state.turnQueueIds.length > 0
          ? state.turnQueueIds
          : buildTwoCycleTurnQueue(state.players, state.firstSpeakerId);

      if (state.turnCursor + 1 < queue.length) {
        return {
          ...state,
          turnQueueIds: queue,
          turnCursor: state.turnCursor + 1,
        };
      }

      // Tất cả thành viên còn sống đã kết thúc đủ 2 lượt chơi -> Mở Phòng Bình Chọn!
      return {
        ...state,
        phase: 'VOTING',
        roundNotice: null,
      };
    }

    case 'START_VOTING': {
      if (state.phase !== 'DISCUSSING') return state;
      return {
        ...state,
        phase: 'VOTING',
        roundNotice: null,
      };
    }

    case 'CANCEL_VOTING': {
      if (state.phase !== 'VOTING') return state;
      return {
        ...state,
        phase: 'DISCUSSING',
      };
    }

    case 'ELIMINATE_PLAYER': {
      if (state.phase !== 'VOTING') return state;
      const rng = action.rng ?? Math.random;
      const target = state.players.find(
        (p) => p.id === action.playerId && p.alive,
      );
      if (!target) return state;

      const revealInfo = {
        playerId: target.id,
        playerName: target.name,
        role: target.role,
        roundNumber: state.roundNumber,
      };

      // Mọi vai trò (kể cả Mũ trắng) khi bị bầu loại đều bị loại ngay, không có màn đoán từ lật kèo
      const updatedPlayers = state.players.map((p) =>
        p.id === target.id
          ? { ...p, alive: false, eliminatedRound: state.roundNumber }
          : p,
      );

      const nextState = applyPostElimination(state, updatedPlayers, rng);
      return {
        ...nextState,
        recentElimination: revealInfo,
        roundNotice: null,
      };
    }

    case 'ADVANCE_PEACEFUL_ROUND': {
      if (state.phase !== 'VOTING') return state;
      const rng = action.rng ?? Math.random;
      const alivePlayers = state.players.filter((p) => p.alive);
      const nextSpeaker = pickRandomItem(alivePlayers, rng);
      const nextFirstId = nextSpeaker ? nextSpeaker.id : null;
      return {
        ...state,
        phase: 'DISCUSSING',
        roundNumber: state.roundNumber + 1,
        firstSpeakerId: nextFirstId,
        turnQueueIds: buildTwoCycleTurnQueue(state.players, nextFirstId),
        turnCursor: 0,
        recentElimination: null,
        roundNotice:
          action.notice ??
          `Vòng ${state.roundNumber} không có ai bị loại! Bước sang vòng mới.`,
      };
    }

    case 'ACKNOWLEDGE_ELIMINATION': {
      if (!state.recentElimination) return state;
      return { ...state, recentElimination: null };
    }

    case 'RECORD_USED_PAIR': {
      if (
        !state.currentPair ||
        isPairUsed(
          state.usedPairs,
          state.currentPair.wordA,
          state.currentPair.wordB,
        )
      ) {
        const cleanedCache = filterUnusedCachedPairs(
          state.cachedPairs,
          state.usedPairs,
        );
        if (cleanedCache.length === state.cachedPairs.length) {
          return state;
        }
        return { ...state, cachedPairs: cleanedCache };
      }
      const nextUsed = appendPairToUsed(state.usedPairs, state.currentPair);
      return {
        ...state,
        usedPairs: nextUsed,
        cachedPairs: filterUnusedCachedPairs(state.cachedPairs, nextUsed),
      };
    }

    case 'RESET_TO_SETUP': {
      const nextUsed = appendPairToUsed(state.usedPairs, state.currentPair);
      return {
        ...state,
        phase: 'SETUP',
        players: [],
        currentPair: null,
        distributeIndex: 0,
        roundNumber: 1,
        firstSpeakerId: null,
        turnQueueIds: [],
        turnCursor: 0,
        recentElimination: null,
        roundNotice: null,
        winner: null,
        winReason: null,
        usedPairs: nextUsed,
        cachedPairs: filterUnusedCachedPairs(state.cachedPairs, nextUsed),
      };
    }

    default:
      return state;
  }
}
