import type {
  Difficulty,
  EliminationReveal,
  Role,
  WordPair,
} from './types';
import type { VoteAttempt } from './voteTally';

export type OnlineRoomPhase =
  | 'LOBBY'
  | 'DISTRIBUTING'
  | 'DISCUSSING'
  | 'VOTING'
  | 'RESULT';

export type MicLockReason =
  | 'NONE'
  | 'ELIMINATED'
  | 'WAIT_YOUR_TURN'
  | 'DISTRIBUTING';

export interface OnlineRoomConfig {
  civilianCount: number;
  wolfCount: number;
  whiteCount: number;
  theme: string;
  difficulty: Difficulty;
  preventWhiteFirstSpeaker: boolean;
  customRoleMode: boolean;
}

export interface PublicOnlinePlayer {
  id: string;
  name: string;
  connected: boolean;
  alive: boolean;
  eliminatedRound: number | null;
  hasReadyWord: boolean;
  hasVoted: boolean;
  micEnabled: boolean;
  micLocked: boolean;
  micLockReason: MicLockReason;
  revealedRole: Role | null;
  revealedWord: string | null;
}

export interface PublicRoomSnapshot {
  roomId: string;
  phase: OnlineRoomPhase;
  hostId: string;
  myPlayerId: string;
  config: OnlineRoomConfig;
  players: PublicOnlinePlayer[];
  roundNumber: number;
  firstSpeakerId: string | null;
  turnQueueIds: string[];
  turnCursor: number;
  currentSpeakerId: string | null;
  phaseDeadlineMs: number | null;
  serverNowMs: number;
  voteAttempt: VoteAttempt;
  eligibleCandidateIds: string[];
  lastVoteBreakdown: Record<string, number> | null;
  lastBlankVoteCount: number;
  recentElimination: EliminationReveal | null;
  roundNotice: string | null;
  winner: Role | null;
  winReason: string | null;
  revealedPair: WordPair | null;
}

export interface PrivatePlayerSecret {
  isWhite: boolean;
  word: string | null;
}

export type ServerToClientMessage =
  | { type: 'ROOM_SNAPSHOT'; snapshot: PublicRoomSnapshot }
  | { type: 'YOUR_SECRET'; secret: PrivatePlayerSecret | null }
  | { type: 'ROOM_ERROR'; message: string }
  | {
      type: 'WEBRTC_SIGNAL';
      fromPlayerId: string;
      payload: WebRtcSignalPayload;
    }
  | {
      type: 'VOICE_AUDIO_CHUNK';
      fromPlayerId: string;
      seq: number;
      sampleRate: number;
      data: string;
    }
  | { type: 'PONG' };

export type WebRtcSignalPayload =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | {
      kind: 'ice';
      candidate: string;
      sdpMid: string | null;
      sdpMLineIndex: number | null;
    };

export type ClientToServerMessage =
  | { type: 'PING' }
  | { type: 'CHECK_DEADLINE' }
  | { type: 'SYNC_USED_PAIRS'; usedPairs: string[] }
  | { type: 'UPDATE_LOBBY_CONFIG'; patch: Partial<OnlineRoomConfig> }
  | { type: 'KICK_PLAYER'; playerId: string }
  | { type: 'START_ONLINE_GAME' }
  | { type: 'MARK_WORD_READY' }
  | { type: 'FORCE_END_DISTRIBUTE' }
  | { type: 'END_SPEAKER_TURN' }
  | { type: 'CAST_VOTE'; targetId: string }
  | { type: 'ACKNOWLEDGE_ELIMINATION' }
  | { type: 'BACK_TO_LOBBY' }
  | { type: 'SET_MIC_STATUS'; enabled: boolean }
  | {
      type: 'WEBRTC_SIGNAL';
      toPlayerId: string;
      payload: WebRtcSignalPayload;
    }
  | {
      type: 'VOICE_AUDIO_CHUNK';
      seq: number;
      sampleRate: number;
      data: string;
      targetIds?: string[];
    };
