export type Role = 'civilian' | 'wolf' | 'white';

export type Phase =
  | 'SETUP'
  | 'DISTRIBUTING'
  | 'DISCUSSING'
  | 'VOTING'
  | 'WHITE_GUESS'
  | 'RESULT';

export type WhiteGuessTrigger = 'ELIMINATED' | 'FINAL_TWO';

export type Difficulty = 'de' | 'trung_binh' | 'kho';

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
  pendingEliminatedId: string | null;
  whiteGuessTrigger: WhiteGuessTrigger | null;
  recentElimination: EliminationReveal | null;
  winner: Role | null;
  winReason: string | null;
  usedPairs: string[];
  cachedPairs: WordPair[];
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
