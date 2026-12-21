export type Role = 'civilian' | 'wolf' | 'white';

export type Phase =
  | 'SETUP'
  | 'DISTRIBUTING'
  | 'DISCUSSING'
  | 'VOTING'
  | 'RESULT';

export type Difficulty = 'de' | 'trung_binh' | 'kho';

export const TURN_DURATION_SECONDS = 40;
export const TURNS_PER_PLAYER_PER_ROUND = 2;
export const VOTE_DURATION_SECONDS = 180;
export const FINAL_COUNTDOWN_SECONDS = 10;
export const BLANK_VOTE_TARGET = 'ABSTAIN';

export const GAME_THEMES = [
  'Đời sống Việt Nam',
  'Ẩm thực',
  'Công sở',
  'Học đường',
  'Giải trí',
  'Du lịch',
] as const;

export type GameTheme = (typeof GAME_THEMES)[number];

export interface WordPair {
  wordA: string;
  wordB: string;
  category: string;
  difficulty: Difficulty;
  hintWhyClose: string;
}

export interface Player {
  id: string;
  name: string;
  role: Role;
  word: string | null;
  alive: boolean;
  eliminatedRound: number | null;
  hasSeenWord: boolean;
}

export interface GameConfig {
  playerNames: string[];
  civilianCount: number;
  wolfCount: number;
  whiteCount: number;
  theme: string;
  difficulty: Difficulty;
  showRoleToWolfAndCiv: boolean;
  preventWhiteFirstSpeaker: boolean;
  customRoleMode: boolean;
}

export interface EliminationReveal {
  playerId: string;
  playerName: string;
  role: Role;
  roundNumber: number;
}

export interface GameState {
  schemaVersion: 1;
  phase: Phase;
  config: GameConfig;
  players: Player[];
  currentPair: WordPair | null;
  distributeIndex: number;
  roundNumber: number;
  firstSpeakerId: string | null;
  turnQueueIds: string[];
  turnCursor: number;
  recentElimination: EliminationReveal | null;
  roundNotice: string | null;
  winner: Role | null;
  winReason: string | null;
  usedPairs: string[];
  cachedPairs: WordPair[];
}

/**
 * Xây dựng hàng đợi lượt nói cho 1 vòng:
 * Bắt đầu từ firstSpeakerId theo thứ tự vòng tròn những người còn sống, lặp lại đủ 2 hiệp (2 lượt / mỗi thành viên).
 */
export function buildTwoCycleTurnQueue(
  players: readonly Pick<Player, 'id' | 'alive'>[],
  firstSpeakerId: string | null,
  cycles = TURNS_PER_PLAYER_PER_ROUND,
): string[] {
  const aliveIds = players.filter((p) => p.alive).map((p) => p.id);
  if (aliveIds.length === 0) return [];

  const startIdx = firstSpeakerId ? aliveIds.indexOf(firstSpeakerId) : -1;
  const orderedOnce =
    startIdx >= 0
      ? [...aliveIds.slice(startIdx), ...aliveIds.slice(0, startIdx)]
      : aliveIds;

  const queue: string[] = [];
  for (let c = 0; c < cycles; c++) {
    queue.push(...orderedOnce);
  }
  return queue;
}

export function normalizeWord(word: string): string {
  return word.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizePairKey(wordA: string, wordB: string): string {
  return `${normalizeWord(wordA)}|${normalizeWord(wordB)}`;
}

export function canonicalPairKey(wordA: string, wordB: string): string {
  const a = normalizeWord(wordA);
  const b = normalizeWord(wordB);
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

export function isPairUsed(
  usedPairs: readonly string[],
  wordA: string,
  wordB: string,
): boolean {
  const forward = normalizePairKey(wordA, wordB);
  const reverse = normalizePairKey(wordB, wordA);
  return usedPairs.includes(forward) || usedPairs.includes(reverse);
}
