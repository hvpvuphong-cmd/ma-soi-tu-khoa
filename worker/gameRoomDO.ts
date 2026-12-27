import fallbackPairsJson from '../src/assets/fallback_pairs.json';
import type {
  ClientToServerMessage,
  MicLockReason,
  OnlineRoomConfig,
  OnlineRoomPhase,
  PrivatePlayerSecret,
  PublicOnlinePlayer,
  PublicRoomSnapshot,
  ServerToClientMessage,
} from '../src/core/onlineTypes';
import {
  getDefaultRoleCounts,
  MAX_PLAYERS,
  MIN_PLAYERS,
  validateRoleConfig,
} from '../src/core/roleBalance';
import {
  BLANK_VOTE_TARGET,
  buildTwoCycleTurnQueue,
  canonicalPairKey,
  GAME_THEMES,
  isPairUsed,
  normalizePairKey,
  TURN_DURATION_SECONDS,
  VOTE_DURATION_SECONDS,
  type EliminationReveal,
  type Player,
  type Role,
  type WordPair,
} from '../src/core/types';
import { tallyIndividualVotes, type VoteAttempt } from '../src/core/voteTally';
import { evaluatePostElimination } from '../src/core/winCondition';
import type { Env } from './index';

interface InternalRoomPlayer {
  id: string;
  token: string;
  name: string;
  role: Role;
  word: string | null;
  alive: boolean;
  eliminatedRound: number | null;
  hasReadyWord: boolean;
  micEnabled: boolean;
  socket: WebSocket | null;
}

const FALLBACK_PAIRS: readonly WordPair[] = fallbackPairsJson as WordPair[];

function fisherYates<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function pickRandom<T>(items: readonly T[]): T | null {
  if (items.length === 0) return null;
  return items[Math.floor(Math.random() * items.length)];
}

export class GameRoomDO {
  private roomId = '';
  private initialized = false;
  private phase: OnlineRoomPhase = 'LOBBY';
  private hostId = '';
  private nextSeatSeq = 1;
  private players: InternalRoomPlayer[] = [];
  private config: OnlineRoomConfig = {
    civilianCount: 3,
    wolfCount: 1,
    whiteCount: 1,
    theme: GAME_THEMES[0],
    difficulty: 'trung_binh',
    preventWhiteFirstSpeaker: true,
    customRoleMode: false,
  };
  private currentPair: WordPair | null = null;
  private usedPairs: string[] = [];
  private deviceExcludedByPlayerId = new Map<string, Set<string>>();
  private roundNumber = 1;
  private firstSpeakerId: string | null = null;
  private turnQueueIds: string[] = [];
  private turnCursor = 0;
  private phaseDeadlineMs: number | null = null;
  private voteAttempt: VoteAttempt = 1;
  private eligibleCandidateIds: string[] = [];
  private votesByVoterId: Record<string, string> = {};
  private lastVoteBreakdown: Record<string, number> | null = null;
  private lastBlankVoteCount = 0;
  private recentElimination: EliminationReveal | null = null;
  private roundNotice: string | null = null;
  private winner: Role | null = null;
  private winReason: string | null = null;

  constructor(
    private readonly _state: DurableObjectState,
    private readonly _env: Env,
  ) {
    void this._env;
  }

  /**
   * Bộ hẹn giờ tự động của Cloudflare Durable Object:
   * - Hết 40 giây lượt nói -> Tự chuyển sang lượt người tiếp theo (hoặc mở Phòng Bình Chọn sau khi đủ 2 lượt/người).
   * - Hết 3 phút (180 giây) bình chọn -> Tự tính phiếu trắng cho ai chưa bầu và chốt kết quả!
   */
  async alarm(): Promise<void> {
    this.checkAndProcessExpiredDeadline();
  }

  private scheduleAlarm(deadlineMs: number | null): void {
    this.phaseDeadlineMs = deadlineMs;
    if (deadlineMs !== null) {
      void this._state.storage.setAlarm(deadlineMs).catch(() => {});
    } else {
      void this._state.storage.deleteAlarm().catch(() => {});
    }
  }

  private checkAndProcessExpiredDeadline(): void {
    if (this.recentElimination || this.phaseDeadlineMs === null) return;
    const now = Date.now();
    // Dung sai 250ms để khớp mượt với đồng hồ đếm ngược về 0 trên client
    if (now + 250 < this.phaseDeadlineMs) return;

    if (this.phase === 'DISCUSSING') {
      this.advanceSpeakerOrEnterVoting();
      this.broadcastSnapshots();
      return;
    }

    if (this.phase === 'VOTING') {
      this.executeVoteTally();
      this.broadcastSnapshots();
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.endsWith('/init') && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        roomId?: string;
      };
      this.roomId = (body.roomId || '').trim();
      this.initialized = true;
      return new Response(JSON.stringify({ ok: true, roomId: this.roomId }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname.endsWith('/exists') && request.method === 'GET') {
      return new Response(
        JSON.stringify({ exists: this.initialized, phase: this.phase }),
        {
          status: this.initialized ? 200 : 404,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }

    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket Upgrade', { status: 426 });
    }

    const roomIdParam = (url.searchParams.get('roomId') || '').trim();
    const token = (url.searchParams.get('token') || '').trim();
    const rawName = (url.searchParams.get('name') || '').trim();
    const isCreate = url.searchParams.get('create') === '1';

    if (!token || token.length < 6) {
      return new Response('Missing client token', { status: 400 });
    }

    if (isCreate && !this.initialized) {
      this.initialized = true;
      this.roomId = roomIdParam;
    }

    if (!this.initialized) {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.sendJson(server, {
        type: 'ROOM_ERROR',
        message: 'Mã phòng không tồn tại hoặc đã đóng.',
      });
      server.close(4404, 'Room not found');
      return new Response(null, { status: 101, webSocket: client });
    }

    if (!this.roomId && roomIdParam) {
      this.roomId = roomIdParam;
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const cleanName = (rawName || `Người chơi ${this.nextSeatSeq}`).slice(
      0,
      24,
    );

    let player = this.players.find((p) => p.token === token) ?? null;

    if (player) {
      if (player.socket && player.socket !== server) {
        try {
          player.socket.close(4000, 'Replaced by newer connection');
        } catch {
          // Bỏ qua
        }
      }
      if (this.phase === 'LOBBY' && rawName) {
        player.name = cleanName;
      }
      player.socket = server;
    } else {
      if (this.phase !== 'LOBBY') {
        this.sendJson(server, {
          type: 'ROOM_ERROR',
          message:
            'Phòng này đang trong ván chơi. Vui lòng đợi nhóm về sảnh chờ!',
        });
        server.close(4403, 'Game already in progress');
        return new Response(null, { status: 101, webSocket: client });
      }

      if (this.players.length >= MAX_PLAYERS) {
        this.sendJson(server, {
          type: 'ROOM_ERROR',
          message: `Phòng đã đủ tối đa ${MAX_PLAYERS} người chơi.`,
        });
        server.close(4403, 'Room full');
        return new Response(null, { status: 101, webSocket: client });
      }

      const id = `p_${this.nextSeatSeq++}`;
      player = {
        id,
        token,
        name: cleanName,
        role: 'civilian',
        word: null,
        alive: true,
        eliminatedRound: null,
        hasReadyWord: false,
        micEnabled: false,
        socket: server,
      };
      this.players.push(player);
      if (!this.hostId || !this.players.some((p) => p.id === this.hostId)) {
        this.hostId = player.id;
      }
      this.syncAutoRoleCounts();
    }

    const activePlayer = player;

    server.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      try {
        const msg = JSON.parse(event.data) as ClientToServerMessage;
        this.handleClientMessage(activePlayer, msg);
      } catch {
        // Bỏ qua gói tin lỗi
      }
    });

    const handleDisconnect = () => {
      if (activePlayer.socket === server) {
        activePlayer.socket = null;
        activePlayer.micEnabled = false;

        if (this.phase === 'LOBBY') {
          const connectedHost = this.players.find(
            (p) => p.id === this.hostId && p.socket !== null,
          );
          if (!connectedHost) {
            const nextHost = this.players.find((p) => p.socket !== null);
            if (nextHost) {
              this.hostId = nextHost.id;
            }
          }
        }
        this.broadcastSnapshots();
      }
    };

    server.addEventListener('close', handleDisconnect);
    server.addEventListener('error', handleDisconnect);

    this.checkAndProcessExpiredDeadline();
    this.broadcastSnapshots();
    this.sendSecretToPlayer(activePlayer);

    return new Response(null, { status: 101, webSocket: client });
  }

  private getCurrentSpeakerId(): string | null {
    if (this.phase !== 'DISCUSSING') return null;
    return this.turnQueueIds[this.turnCursor] ?? null;
  }

  /**
   * Quy tắc khóa/mở Mic chính xác theo từng pha:
   * - Người đã bị loại (!p.alive) khi chưa tới RESULT/LOBBY: khóa Mic ('ELIMINATED') cho tới hết ván.
   * - Pha DISTRIBUTING: tạm khóa Mic ('DISTRIBUTING') khi mọi người xem từ.
   * - Pha DISCUSSING (theo lượt 40s): CHỈ người đang tới lượt (currentSpeakerId) mới được mở Mic ('NONE');
   *   tất cả thành viên còn lại bị khóa Mic ('WAIT_YOUR_TURN').
   * - Pha VOTING (phòng bình chọn 3 phút): TẤT CẢ thành viên còn sống đều được mở Mic ('NONE')!
   * - Pha LOBBY & RESULT: tất cả đều mở Mic tự do ('NONE').
   */
  private getMicLockReason(p: InternalRoomPlayer): MicLockReason {
    if (this.phase === 'LOBBY' || this.phase === 'RESULT') {
      return 'NONE';
    }
    if (!p.alive) {
      return 'ELIMINATED';
    }
    if (this.recentElimination) {
      // Trong lúc đang xem công bố vai trò người bị loại, những người còn sống vẫn mở Mic bình luận!
      return 'NONE';
    }
    if (this.phase === 'DISTRIBUTING') {
      return 'DISTRIBUTING';
    }
    if (this.phase === 'DISCUSSING') {
      const currentSpeakerId = this.getCurrentSpeakerId();
      return p.id === currentSpeakerId ? 'NONE' : 'WAIT_YOUR_TURN';
    }
    // this.phase === 'VOTING' && p.alive
    return 'NONE';
  }

  private syncAutoRoleCounts(): void {
    const count = this.players.length;
    if (count < MIN_PLAYERS || count > MAX_PLAYERS) return;
    if (!this.config.customRoleMode) {
      const defaults = getDefaultRoleCounts(count);
      this.config = { ...this.config, ...defaults };
    } else {
      const newCiv = count - this.config.wolfCount - this.config.whiteCount;
      if (newCiv >= this.config.wolfCount + 1) {
        this.config = { ...this.config, civilianCount: newCiv };
      } else {
        const defaults = getDefaultRoleCounts(count);
        this.config = { ...this.config, ...defaults };
      }
    }
  }

  private sendJson(ws: WebSocket | null, msg: ServerToClientMessage): void {
    if (!ws) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket đã đóng
    }
  }

  private sendSecretToPlayer(player: InternalRoomPlayer): void {
    if (this.phase === 'LOBBY') {
      this.sendJson(player.socket, { type: 'YOUR_SECRET', secret: null });
      return;
    }
    const secret: PrivatePlayerSecret =
      player.role === 'white'
        ? { isWhite: true, word: null }
        : { isWhite: false, word: player.word };
    this.sendJson(player.socket, { type: 'YOUR_SECRET', secret });
  }

  private buildSnapshotFor(viewerId: string): PublicRoomSnapshot {
    const isResult = this.phase === 'RESULT';
    const currentSpeakerId = this.getCurrentSpeakerId();
    const nowMs = Date.now();

    const publicPlayers: PublicOnlinePlayer[] = this.players.map((p) => {
      const lockReason = this.getMicLockReason(p);
      const locked = lockReason !== 'NONE';
      return {
        id: p.id,
        name: p.name,
        connected: p.socket !== null,
        alive: p.alive,
        eliminatedRound: p.eliminatedRound,
        hasReadyWord: p.hasReadyWord,
        hasVoted: Boolean(this.votesByVoterId[p.id]),
        micEnabled: locked ? false : p.micEnabled,
        micLocked: locked,
        micLockReason: lockReason,
        revealedRole: isResult || !p.alive ? p.role : null,
        revealedWord: isResult ? p.word : null,
      };
    });

    return {
      roomId: this.roomId,
      phase: this.phase,
      hostId: this.hostId,
      myPlayerId: viewerId,
      config: { ...this.config },
      players: publicPlayers,
      roundNumber: this.roundNumber,
      firstSpeakerId: this.firstSpeakerId,
      turnQueueIds: [...this.turnQueueIds],
      turnCursor: this.turnCursor,
      currentSpeakerId,
      phaseDeadlineMs: this.recentElimination ? null : this.phaseDeadlineMs,
      serverNowMs: nowMs,
      voteAttempt: this.voteAttempt,
      eligibleCandidateIds: [...this.eligibleCandidateIds],
      lastVoteBreakdown: this.lastVoteBreakdown
        ? { ...this.lastVoteBreakdown }
        : null,
      lastBlankVoteCount: this.lastBlankVoteCount,
      recentElimination: this.recentElimination,
      roundNotice: this.roundNotice,
      winner: this.winner,
      winReason: this.winReason,
      revealedPair: isResult ? this.currentPair : null,
    };
  }

  private broadcastSnapshots(): void {
    for (const p of this.players) {
      if (!p.socket) continue;
      this.sendJson(p.socket, {
        type: 'ROOM_SNAPSHOT',
        snapshot: this.buildSnapshotFor(p.id),
      });
    }
  }

  private pickPairForMatch(): WordPair {
    const wantTheme =
      this.config.theme && this.config.theme !== 'Ngẫu nhiên'
        ? this.config.theme
        : null;

    const roomUsedCanonical = new Set<string>();
    for (const raw of this.usedPairs) {
      const parts = raw.split('|');
      if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
        roomUsedCanonical.add(canonicalPairKey(parts[0], parts[1]));
      }
    }

    const hostExcluded =
      this.deviceExcludedByPlayerId.get(this.hostId) ?? new Set<string>();
    const allDevicesExcluded = new Set<string>();
    for (const p of this.players) {
      const pSet = this.deviceExcludedByPlayerId.get(p.id);
      if (!pSet) continue;
      for (const cKey of pSet) {
        allDevicesExcluded.add(cKey);
      }
    }

    const unusedAcrossAllDevices = FALLBACK_PAIRS.filter((p) => {
      const cKey = canonicalPairKey(p.wordA, p.wordB);
      return !roomUsedCanonical.has(cKey) && !allDevicesExcluded.has(cKey);
    });
    const unusedOnHostDevice = FALLBACK_PAIRS.filter((p) => {
      const cKey = canonicalPairKey(p.wordA, p.wordB);
      return !roomUsedCanonical.has(cKey) && !hostExcluded.has(cKey);
    });
    const unusedInRoom = FALLBACK_PAIRS.filter((p) => {
      const cKey = canonicalPairKey(p.wordA, p.wordB);
      return !roomUsedCanonical.has(cKey);
    });

    const pool =
      unusedAcrossAllDevices.length > 0
        ? unusedAcrossAllDevices
        : unusedOnHostDevice.length > 0
          ? unusedOnHostDevice
          : unusedInRoom.length > 0
            ? unusedInRoom
            : FALLBACK_PAIRS;

    const tier1 = pool.filter(
      (p) =>
        (!wantTheme || p.category === wantTheme) &&
        p.difficulty === this.config.difficulty,
    );
    const tier2 = wantTheme ? pool.filter((p) => p.category === wantTheme) : [];
    const tier3 = pool.filter((p) => p.difficulty === this.config.difficulty);

    const picked =
      pickRandom(tier1) ??
      pickRandom(tier2) ??
      pickRandom(tier3) ??
      pickRandom(pool) ??
      FALLBACK_PAIRS[0];

    if (Math.random() < 0.5) {
      return { ...picked };
    }
    return {
      ...picked,
      wordA: picked.wordB,
      wordB: picked.wordA,
    };
  }

  private recordCurrentPairUsed(): void {
    if (!this.currentPair) return;
    if (
      !isPairUsed(
        this.usedPairs,
        this.currentPair.wordA,
        this.currentPair.wordB,
      )
    ) {
      this.usedPairs.push(
        normalizePairKey(this.currentPair.wordA, this.currentPair.wordB),
      );
    }
  }

  private toCorePlayers(): Player[] {
    return this.players.map((p) => ({
      id: p.id,
      name: p.name,
      role: p.role,
      word: p.word,
      alive: p.alive,
      eliminatedRound: p.eliminatedRound,
      hasSeenWord: p.hasReadyWord,
    }));
  }

  private beginDiscussingRound(armTimerNow: boolean): void {
    this.phase = 'DISCUSSING';
    this.turnQueueIds = buildTwoCycleTurnQueue(
      this.players,
      this.firstSpeakerId,
    );
    this.turnCursor = 0;
    if (armTimerNow && this.turnQueueIds.length > 0) {
      this.scheduleAlarm(Date.now() + TURN_DURATION_SECONDS * 1000);
    } else {
      this.scheduleAlarm(null);
    }
  }

  private advanceSpeakerOrEnterVoting(): void {
    if (this.phase !== 'DISCUSSING') return;

    let nextCursor = this.turnCursor + 1;
    // Bỏ qua nếu có ghế nào không còn sống
    while (nextCursor < this.turnQueueIds.length) {
      const pid = this.turnQueueIds[nextCursor];
      const p = this.players.find((item) => item.id === pid);
      if (p && p.alive) break;
      nextCursor++;
    }

    if (nextCursor < this.turnQueueIds.length) {
      this.turnCursor = nextCursor;
      this.scheduleAlarm(Date.now() + TURN_DURATION_SECONDS * 1000);
      return;
    }

    // Mỗi thành viên còn sống đã kết thúc đủ 2 lượt chơi -> Mở Phòng Bình Chọn 3 phút!
    this.startVotingRound(1);
  }

  private startVotingRound(
    attempt: VoteAttempt,
    customCandidates?: string[],
  ): void {
    this.phase = 'VOTING';
    this.voteAttempt = attempt;
    this.eligibleCandidateIds =
      customCandidates ??
      this.players.filter((p) => p.alive).map((p) => p.id);
    this.votesByVoterId = {};
    if (attempt === 1) {
      this.lastVoteBreakdown = null;
      this.lastBlankVoteCount = 0;
      this.roundNotice = null;
    }
    this.scheduleAlarm(Date.now() + VOTE_DURATION_SECONDS * 1000);
  }

  private executeVoteTally(): void {
    const aliveVoters = this.players
      .filter((p) => p.alive)
      .map((p) => p.id);

    const result = tallyIndividualVotes({
      votesByVoterId: this.votesByVoterId,
      eligibleVoterIds: aliveVoters,
      eligibleCandidateIds: this.eligibleCandidateIds,
      attempt: this.voteAttempt,
    });

    this.lastVoteBreakdown = result.countsByCandidateId;
    this.lastBlankVoteCount = result.blankVoteCount;
    this.votesByVoterId = {};

    if (result.status === 'ELIMINATE') {
      const target = this.players.find((p) => p.id === result.eliminatedId);
      if (!target) return;

      // Bỏ hẳn màn "Cơ hội lật kèo của Mũ trắng": mọi vai trò bị chọn đều bị loại ngay & công bố vai trò!
      target.alive = false;
      target.eliminatedRound = this.roundNumber;
      target.micEnabled = false;
      this.roundNotice = null;
      this.recentElimination = {
        playerId: target.id,
        playerName: target.name,
        role: target.role,
        roundNumber: this.roundNumber,
      };
      this.scheduleAlarm(null);

      const outcome = evaluatePostElimination(this.toCorePlayers());
      if (outcome.type === 'WIN') {
        this.phase = 'RESULT';
        this.winner = outcome.winner;
        this.winReason = outcome.winReason;
        this.recordCurrentPairUsed();
      } else {
        const alivePlayers = this.players.filter((p) => p.alive);
        const speaker = pickRandom(alivePlayers);
        this.roundNumber += 1;
        this.firstSpeakerId = speaker ? speaker.id : null;
        // Chưa chạy đồng hồ 40s của vòng mới cho tới khi đóng màn Công bố vai trò!
        this.beginDiscussingRound(false);
      }
      return;
    }

    if (result.status === 'RUNOFF') {
      const tiedNames = result.tiedCandidateIds
        .map((id) => this.players.find((p) => p.id === id)?.name ?? id)
        .join(', ');
      this.roundNotice = `Hòa phiếu cao nhất (${tiedNames})! Mở vòng bầu phụ 3 phút.`;
      this.startVotingRound(2, result.tiedCandidateIds);
      return;
    }

    // Không ai bị loại (tất cả phiếu trắng hoặc hòa lần 2) -> Sang vòng mới
    const prevRound = this.roundNumber;
    const alivePlayers = this.players.filter((p) => p.alive);
    const speaker = pickRandom(alivePlayers);
    this.roundNumber += 1;
    this.firstSpeakerId = speaker ? speaker.id : null;
    this.recentElimination = null;
    this.roundNotice =
      result.totalCandidateVotes === 0
        ? `Vòng ${prevRound} toàn bộ là phiếu trắng nên không ai bị loại!`
        : `Vòng ${prevRound} vẫn hòa phiếu ở lượt bầu phụ nên không ai bị loại!`;
    this.beginDiscussingRound(true);
  }

  private handleClientMessage(
    sender: InternalRoomPlayer,
    msg: ClientToServerMessage,
  ): void {
    const isHost = sender.id === this.hostId;

    switch (msg.type) {
      case 'PING': {
        this.sendJson(sender.socket, { type: 'PONG' });
        return;
      }

      case 'CHECK_DEADLINE': {
        this.checkAndProcessExpiredDeadline();
        return;
      }

      case 'SYNC_USED_PAIRS': {
        if (!Array.isArray(msg.usedPairs)) return;
        const set =
          this.deviceExcludedByPlayerId.get(sender.id) ?? new Set<string>();
        for (const raw of msg.usedPairs.slice(-2000)) {
          if (typeof raw !== 'string' || raw.length > 80) continue;
          const parts = raw.split('|');
          if (parts.length !== 2) continue;
          const a = parts[0].trim();
          const b = parts[1].trim();
          if (a && b) {
            set.add(canonicalPairKey(a, b));
          }
        }
        this.deviceExcludedByPlayerId.set(sender.id, set);
        return;
      }

      case 'WEBRTC_SIGNAL': {
        const target = this.players.find((p) => p.id === msg.toPlayerId);
        if (!target || !target.socket || target.id === sender.id) return;
        this.sendJson(target.socket, {
          type: 'WEBRTC_SIGNAL',
          fromPlayerId: sender.id,
          payload: msg.payload,
        });
        return;
      }

      case 'VOICE_AUDIO_CHUNK': {
        // Kiểm soát quyền mở Mic tại máy chủ (tại LOBBY / RESULT / VOTING người sống / DISCUSSING đúng lượt đều = 'NONE')
        if (this.getMicLockReason(sender) !== 'NONE') return;
        if (
          typeof msg.data !== 'string' ||
          msg.data.length === 0 ||
          msg.data.length > 16_384
        ) {
          return;
        }
        if (!sender.micEnabled) {
          sender.micEnabled = true;
          this.broadcastSnapshots();
        }

        const sampleRate =
          typeof msg.sampleRate === 'number' &&
          msg.sampleRate >= 8000 &&
          msg.sampleRate <= 24000
            ? msg.sampleRate
            : 12000;
        const seq = typeof msg.seq === 'number' ? msg.seq : 0;
        const targetSet =
          Array.isArray(msg.targetIds) && msg.targetIds.length > 0
            ? new Set(msg.targetIds)
            : null;

        const outbound: ServerToClientMessage = {
          type: 'VOICE_AUDIO_CHUNK',
          fromPlayerId: sender.id,
          seq,
          sampleRate,
          data: msg.data,
        };
        const serialized = JSON.stringify(outbound);

        for (const p of this.players) {
          if (!p.socket || p.id === sender.id) continue;
          if (targetSet && !targetSet.has(p.id)) continue;
          try {
            p.socket.send(serialized);
          } catch {
            // Socket đã đóng
          }
        }
        return;
      }

      case 'SET_MIC_STATUS': {
        const lockReason = this.getMicLockReason(sender);
        sender.micEnabled = lockReason === 'NONE' ? Boolean(msg.enabled) : false;
        this.broadcastSnapshots();
        return;
      }

      case 'UPDATE_LOBBY_CONFIG': {
        if (!isHost || this.phase !== 'LOBBY') return;
        this.config = { ...this.config, ...msg.patch };
        if (msg.patch.customRoleMode === false) {
          this.syncAutoRoleCounts();
        }
        this.broadcastSnapshots();
        return;
      }

      case 'KICK_PLAYER': {
        if (!isHost || this.phase !== 'LOBBY') return;
        if (msg.playerId === sender.id) return;
        const idx = this.players.findIndex((p) => p.id === msg.playerId);
        if (idx === -1) return;
        const [removed] = this.players.splice(idx, 1);
        this.deviceExcludedByPlayerId.delete(removed.id);
        if (removed.socket) {
          this.sendJson(removed.socket, {
            type: 'ROOM_ERROR',
            message: 'Chủ phòng đã mời bạn rời khỏi sảnh chờ.',
          });
          try {
            removed.socket.close(4401, 'Kicked by host');
          } catch {
            // Bỏ qua
          }
        }
        this.syncAutoRoleCounts();
        this.broadcastSnapshots();
        return;
      }

      case 'START_ONLINE_GAME': {
        if (!isHost || this.phase !== 'LOBBY') return;
        const total = this.players.length;
        this.syncAutoRoleCounts();
        const check = validateRoleConfig(
          {
            civilianCount: this.config.civilianCount,
            wolfCount: this.config.wolfCount,
            whiteCount: this.config.whiteCount,
          },
          total,
        );
        if (!check.valid) {
          this.sendJson(sender.socket, {
            type: 'ROOM_ERROR',
            message:
              check.error ??
              `Cần từ ${MIN_PLAYERS} đến ${MAX_PLAYERS} người để bắt đầu ván.`,
          });
          return;
        }

        const pair = this.pickPairForMatch();
        this.currentPair = pair;

        const rolePool: Role[] = fisherYates([
          ...Array<Role>(this.config.civilianCount).fill('civilian'),
          ...Array<Role>(this.config.wolfCount).fill('wolf'),
          ...Array<Role>(this.config.whiteCount).fill('white'),
        ]);

        this.players.forEach((p, idx) => {
          const role = rolePool[idx];
          p.role = role;
          p.word =
            role === 'civilian'
              ? pair.wordA
              : role === 'wolf'
                ? pair.wordB
                : null;
          p.alive = true;
          p.eliminatedRound = null;
          p.hasReadyWord = false;
        });

        const speakerPool = this.config.preventWhiteFirstSpeaker
          ? this.players.filter((p) => p.role !== 'white')
          : this.players;
        const first = pickRandom(
          speakerPool.length > 0 ? speakerPool : this.players,
        );

        this.phase = 'DISTRIBUTING';
        this.roundNumber = 1;
        this.firstSpeakerId = first ? first.id : this.players[0].id;
        this.turnQueueIds = [];
        this.turnCursor = 0;
        this.scheduleAlarm(null);
        this.voteAttempt = 1;
        this.eligibleCandidateIds = [];
        this.votesByVoterId = {};
        this.lastVoteBreakdown = null;
        this.lastBlankVoteCount = 0;
        this.recentElimination = null;
        this.roundNotice = null;
        this.winner = null;
        this.winReason = null;

        for (const p of this.players) {
          this.sendSecretToPlayer(p);
        }
        this.broadcastSnapshots();
        return;
      }

      case 'MARK_WORD_READY': {
        if (this.phase !== 'DISTRIBUTING') return;
        sender.hasReadyWord = true;
        const connectedPlayers = this.players.filter((p) => p.socket !== null);
        const allReady =
          connectedPlayers.length > 0 &&
          connectedPlayers.every((p) => p.hasReadyWord);
        if (allReady) {
          this.beginDiscussingRound(true);
        }
        this.broadcastSnapshots();
        return;
      }

      case 'FORCE_END_DISTRIBUTE': {
        if (!isHost || this.phase !== 'DISTRIBUTING') return;
        this.beginDiscussingRound(true);
        this.broadcastSnapshots();
        return;
      }

      case 'END_SPEAKER_TURN': {
        if (this.phase !== 'DISCUSSING' || this.recentElimination) return;
        const currentSpeakerId = this.getCurrentSpeakerId();
        // Chỉ người đang tới lượt (hoặc Chủ phòng khi người nói mất mạng) mới được kết thúc lượt
        const speakerObj = this.players.find((p) => p.id === currentSpeakerId);
        const speakerOffline = !speakerObj || speakerObj.socket === null;
        if (sender.id !== currentSpeakerId && !(isHost && speakerOffline)) {
          return;
        }
        this.advanceSpeakerOrEnterVoting();
        this.broadcastSnapshots();
        return;
      }

      case 'CAST_VOTE': {
        if (this.phase !== 'VOTING' || !sender.alive || this.recentElimination) {
          return;
        }
        const isBlank = msg.targetId === BLANK_VOTE_TARGET;
        if (!isBlank && !this.eligibleCandidateIds.includes(msg.targetId)) {
          return;
        }
        this.votesByVoterId[sender.id] = msg.targetId;

        const aliveConnected = this.players.filter(
          (p) => p.alive && p.socket !== null,
        );
        const allVoted =
          aliveConnected.length > 0 &&
          aliveConnected.every((p) => Boolean(this.votesByVoterId[p.id]));

        // Ngay khi tất cả thành viên còn sống đã bình chọn xong -> Kết thúc bình chọn tức thì!
        if (allVoted) {
          this.executeVoteTally();
        }
        this.broadcastSnapshots();
        return;
      }

      case 'ACKNOWLEDGE_ELIMINATION': {
        if (!isHost || !this.recentElimination) return;
        this.recentElimination = null;
        // Nếu ván chưa kết thúc và vừa bước sang vòng mới -> Bắt đầu đếm ngược 40s cho người đầu tiên!
        if (this.phase === 'DISCUSSING' && this.turnQueueIds.length > 0) {
          this.scheduleAlarm(Date.now() + TURN_DURATION_SECONDS * 1000);
        }
        this.broadcastSnapshots();
        return;
      }

      case 'BACK_TO_LOBBY': {
        if (!isHost) return;
        this.recordCurrentPairUsed();
        this.phase = 'LOBBY';
        this.currentPair = null;
        this.roundNumber = 1;
        this.firstSpeakerId = null;
        this.turnQueueIds = [];
        this.turnCursor = 0;
        this.scheduleAlarm(null);
        this.voteAttempt = 1;
        this.eligibleCandidateIds = [];
        this.votesByVoterId = {};
        this.lastVoteBreakdown = null;
        this.lastBlankVoteCount = 0;
        this.recentElimination = null;
        this.roundNotice = null;
        this.winner = null;
        this.winReason = null;

        const aliveIds = new Set(
          this.players.filter((p) => p.socket !== null).map((p) => p.id),
        );
        for (const pid of this.deviceExcludedByPlayerId.keys()) {
          if (!aliveIds.has(pid)) {
            this.deviceExcludedByPlayerId.delete(pid);
          }
        }
        this.players = this.players.filter((p) => p.socket !== null);
        for (const p of this.players) {
          p.alive = true;
          p.eliminatedRound = null;
          p.hasReadyWord = false;
          p.word = null;
          this.sendSecretToPlayer(p);
        }
        this.syncAutoRoleCounts();
        this.broadcastSnapshots();
        return;
      }
    }
  }
}
