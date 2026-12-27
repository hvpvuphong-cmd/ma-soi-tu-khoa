import type {
  ClientToServerMessage,
  PrivatePlayerSecret,
  PublicRoomSnapshot,
  ServerToClientMessage,
  WebRtcSignalPayload,
} from '../core/onlineTypes';
import {
  loadPermanentUsedPairs,
  recordPermanentUsedPair,
} from '../core/usedPairsStorage';
import {
  computeRmsEnergy,
  decodeMuLawBase64,
  downsampleFloat32,
  encodeMuLawBase64,
  VOICE_RELAY_FRAME_SAMPLES,
  VOICE_RELAY_SAMPLE_RATE,
} from '../core/voiceCodec';
import {
  DEFAULT_CLOUD_SERVER_ORIGIN,
  getConfiguredApiBaseUrl,
  isCapacitorNativeAndroid,
} from './apiOrigin';
import { soundEngine } from './soundService';

const CLIENT_TOKEN_KEY = 'masoi_online_token_v1';
const PLAYER_NAME_KEY = 'masoi_online_name_v1';
const CUSTOM_SERVER_KEY = 'masoi_online_server_v1';
const VOICE_SINK_CONTAINER_ID = 'masoi-voice-sink';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 4,
};

// Ngưỡng phát hiện tiếng nói (VAD) & số gói giữ đuôi âm (hangover ~400ms để không cụt âm cuối tiếng Việt)
const RELAY_VAD_RMS_THRESHOLD = 0.0085;
const RELAY_VAD_HANGOVER_FRAMES = 4;

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

export interface VoicePeerState {
  connected: boolean;
  speaking: boolean;
}

export interface OnlineClientState {
  status: ConnectionStatus;
  snapshot: PublicRoomSnapshot | null;
  secret: PrivatePlayerSecret | null;
  error: string | null;
  voiceJoined: boolean;
  localMicWanted: boolean;
  localMicEffective: boolean;
  localSpeaking: boolean;
  micPermissionError: string | null;
  speakerMuted: boolean;
  peerVoice: Record<string, VoicePeerState>;
}

type Listener = (state: OnlineClientState) => void;

interface PeerSession {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  remoteStream: MediaStream;
  pendingIce: RTCIceCandidateInit[];
  analyserCleanup: (() => void) | null;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  negotiationQueued: boolean;
  hasRemoteTrack: boolean;
  lastRealRtcAudioMs: number;
  relayPlayingUntilMs: number;
}

function getOrCreateClientToken(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_TOKEN_KEY);
    if (existing && existing.length >= 12) return existing;
    const bytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
      '',
    );
    window.localStorage.setItem(CLIENT_TOKEN_KEY, token);
    return token;
  } catch {
    return `tok_${Math.random().toString(36).slice(2)}_${Date.now()}`;
  }
}

export function getSavedOnlineNickname(): string {
  try {
    return window.localStorage.getItem(PLAYER_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveOnlineNickname(name: string): void {
  try {
    window.localStorage.setItem(PLAYER_NAME_KEY, name.trim());
  } catch {
    // Bỏ qua
  }
}

function normalizeServerOriginInput(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  if (
    trimmed.startsWith('127.0.0.1') ||
    trimmed.startsWith('localhost') ||
    trimmed.startsWith('192.168.') ||
    trimmed.startsWith('10.') ||
    /^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(trimmed)
  ) {
    return `http://${trimmed}`;
  }
  return `https://${trimmed}`;
}

export function getSavedServerOrigin(): string {
  const envBase = getConfiguredApiBaseUrl();
  if (envBase) return normalizeServerOriginInput(envBase);
  try {
    return normalizeServerOriginInput(
      window.localStorage.getItem(CUSTOM_SERVER_KEY) ?? '',
    );
  } catch {
    return '';
  }
}

export function saveCustomServerOrigin(originUrl: string): void {
  try {
    const normalized = normalizeServerOriginInput(originUrl);
    if (!normalized) {
      window.localStorage.removeItem(CUSTOM_SERVER_KEY);
    } else {
      window.localStorage.setItem(CUSTOM_SERVER_KEY, normalized);
    }
  } catch {
    // Bỏ qua
  }
}

function resolveHttpBase(): string {
  const configured = getSavedServerOrigin();
  if (configured) return configured;
  if (isCapacitorNativeAndroid()) return DEFAULT_CLOUD_SERVER_ORIGIN;
  return window.location.origin;
}

function toWsOrigin(httpBase: string): string {
  if (httpBase.startsWith('https://')) {
    return `wss://${httpBase.slice('https://'.length)}`;
  }
  if (httpBase.startsWith('http://')) {
    return `ws://${httpBase.slice('http://'.length)}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

function getOrCreateDomVoiceSink(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  let sink = document.getElementById(VOICE_SINK_CONTAINER_ID);
  if (!sink) {
    sink = document.createElement('div');
    sink.id = VOICE_SINK_CONTAINER_ID;
    sink.setAttribute('aria-hidden', 'true');
    sink.style.position = 'fixed';
    sink.style.width = '0';
    sink.style.height = '0';
    sink.style.overflow = 'hidden';
    sink.style.pointerEvents = 'none';
    sink.style.opacity = '0';
    document.body.appendChild(sink);
  }
  return sink;
}

export class OnlineRoomController {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private intentionalClose = false;
  private activeRoomId = '';
  private activeNickname = '';
  private activeServerOverride = '';
  private autoVoicePromptedRoomId = '';

  private localStream: MediaStream | null = null;
  private localMeterCleanup: (() => void) | null = null;
  private relayCaptureCleanup: (() => void) | null = null;
  private relaySeq = 0;

  private peers = new Map<string, PeerSession>();
  private voiceAudioCtx: AudioContext | null = null;
  private voiceCompressor: DynamicsCompressorNode | null = null;
  private audioUnlockPrimed = false;
  private globalUnlockBound = false;

  // Bộ đệm chống giật (jitter buffer) cho luồng thoại chuyển tiếp từng người chơi
  private relayNextPlayTime = new Map<string, number>();
  private relaySpeakingTimers = new Map<string, number>();

  private state: OnlineClientState = {
    status: 'disconnected',
    snapshot: null,
    secret: null,
    error: null,
    voiceJoined: false,
    localMicWanted: true,
    localMicEffective: false,
    localSpeaking: false,
    micPermissionError: null,
    speakerMuted: false,
    peerVoice: {},
  };

  private listeners = new Set<Listener>();

  constructor() {
    this.bindGlobalAudioUnlock();
  }

  private bindGlobalAudioUnlock(): void {
    if (this.globalUnlockBound || typeof window === 'undefined') return;
    this.globalUnlockBound = true;

    const handleGesture = () => {
      this.unlockAudioPlayback();
    };
    window.addEventListener('pointerdown', handleGesture, { passive: true });
    window.addEventListener('touchstart', handleGesture, { passive: true });
    window.addEventListener('keydown', handleGesture, { passive: true });
  }

  private ensureVoiceAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.voiceAudioCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.voiceAudioCtx = new AudioCtx();
      this.voiceCompressor = this.voiceAudioCtx.createDynamicsCompressor();
      this.voiceCompressor.threshold.value = -16;
      this.voiceCompressor.knee.value = 16;
      this.voiceCompressor.ratio.value = 3.5;
      this.voiceCompressor.attack.value = 0.003;
      this.voiceCompressor.release.value = 0.15;
      this.voiceCompressor.connect(this.voiceAudioCtx.destination);
    }
    return this.voiceAudioCtx;
  }

  /**
   * Mở khóa đầu ra loa cho cả WebAudio lẫn mọi thẻ <audio> WebRTC trên Android APK / iOS Safari.
   */
  public unlockAudioPlayback(): void {
    const ctx = this.ensureVoiceAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (!this.audioUnlockPrimed && ctx.state === 'running') {
        try {
          const silent = ctx.createBuffer(1, 1, 22050);
          const src = ctx.createBufferSource();
          src.buffer = silent;
          src.connect(ctx.destination);
          src.start(0);
          this.audioUnlockPrimed = true;
        } catch {
          // Bỏ qua
        }
      }
    }

    for (const [, session] of this.peers) {
      if (session.hasRemoteTrack && session.audioEl.paused) {
        void session.audioEl.play().catch(() => {});
      }
    }
  }

  public getState(): OnlineClientState {
    return this.state;
  }

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private patchState(patch: Partial<OnlineClientState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  public clearError(): void {
    this.patchState({ error: null, micPermissionError: null });
  }

  public async createRoomAndConnect(nickname: string): Promise<boolean> {
    const trimmedName = nickname.trim();
    if (!trimmedName) {
      this.patchState({ error: 'Vui lòng nhập tên hiển thị của bạn.' });
      return false;
    }
    this.unlockAudioPlayback();
    saveOnlineNickname(trimmedName);

    let targetBase = resolveHttpBase();
    if (!targetBase) {
      this.patchState({
        status: 'disconnected',
        error: 'Chưa xác định được địa chỉ máy chủ Phòng Online.',
      });
      return false;
    }

    this.patchState({ status: 'connecting', error: null });

    const tryCreateAt = async (base: string) => {
      const res = await fetch(`${base}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await res.json().catch(() => ({}))) as {
        roomId?: string;
        error?: string;
      };
      return { res, data };
    };

    try {
      let attempt: {
        res: Response;
        data: { roomId?: string; error?: string };
      };
      try {
        attempt = await tryCreateAt(targetBase);
      } catch (err) {
        if (targetBase !== DEFAULT_CLOUD_SERVER_ORIGIN) {
          targetBase = DEFAULT_CLOUD_SERVER_ORIGIN;
          attempt = await tryCreateAt(targetBase);
        } else {
          throw err;
        }
      }

      const { res, data } = attempt;
      if (!res.ok || !data.roomId) {
        this.patchState({
          status: 'disconnected',
          error:
            data.error ??
            `Máy chủ trả lỗi (HTTP ${res.status}). Hãy kiểm tra kết nối mạng.`,
        });
        return false;
      }
      this.activeServerOverride = targetBase;
      this.connectToRoom(data.roomId, trimmedName, true, targetBase);
      return true;
    } catch {
      this.patchState({
        status: 'disconnected',
        error:
          'Không kết nối được máy chủ Phòng Online đám mây. Vui lòng kiểm tra kết nối mạng Internet (Wi-Fi / 4G) của thiết bị!',
      });
      return false;
    }
  }

  public connectToRoom(
    rawRoomId: string,
    nickname: string,
    isCreate = false,
    preferredHttpBase?: string,
  ): void {
    const roomId = rawRoomId.replace(/\D/g, '').slice(0, 6);
    const trimmedName = nickname.trim();
    if (roomId.length !== 6) {
      this.patchState({ error: 'Mã ID phòng gồm đúng 6 chữ số (VD: 482915).' });
      return;
    }
    if (!trimmedName) {
      this.patchState({ error: 'Vui lòng nhập tên hiển thị của bạn.' });
      return;
    }
    this.unlockAudioPlayback();

    const chosenHttpBase =
      preferredHttpBase || this.activeServerOverride || resolveHttpBase();
    if (!chosenHttpBase) {
      this.patchState({
        status: 'disconnected',
        error: 'Chưa xác định được địa chỉ máy chủ Phòng Online.',
      });
      return;
    }

    saveOnlineNickname(trimmedName);
    this.cleanupSocketOnly();
    this.intentionalClose = false;
    this.activeRoomId = roomId;
    this.activeNickname = trimmedName;
    this.activeServerOverride = chosenHttpBase;

    this.patchState({
      status: this.state.snapshot ? 'reconnecting' : 'connecting',
      error: null,
    });

    const token = getOrCreateClientToken();
    const qs = new URLSearchParams({
      token,
      name: trimmedName,
      create: isCreate ? '1' : '0',
    });
    const wsUrl = `${toWsOrigin(chosenHttpBase)}/api/rooms/${roomId}/ws?${qs.toString()}`;

    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      this.patchState({
        status: 'disconnected',
        error: 'Địa chỉ máy chủ WebSocket không hợp lệ.',
      });
      return;
    }

    this.ws = socket;

    let openedOnce = false;
    socket.addEventListener('open', () => {
      if (this.ws !== socket) return;
      openedOnce = true;
      this.patchState({ status: 'connected', error: null });
      this.startHeartbeat();
      const permanentUsed = loadPermanentUsedPairs();
      if (permanentUsed.length > 0) {
        this.send({ type: 'SYNC_USED_PAIRS', usedPairs: permanentUsed });
      }
      if (this.state.voiceJoined) {
        this.syncLocalMicTrackAndBroadcast();
      }
    });

    socket.addEventListener('message', (ev) => {
      if (this.ws !== socket || typeof ev.data !== 'string') return;
      try {
        const msg = JSON.parse(ev.data) as ServerToClientMessage;
        this.handleServerMessage(msg);
      } catch {
        // Bỏ qua gói tin hỏng
      }
    });

    socket.addEventListener('close', (ev) => {
      if (this.ws !== socket) return;
      this.stopHeartbeat();
      this.ws = null;

      if (
        !openedOnce &&
        !this.intentionalClose &&
        chosenHttpBase !== DEFAULT_CLOUD_SERVER_ORIGIN &&
        this.activeRoomId
      ) {
        this.activeServerOverride = DEFAULT_CLOUD_SERVER_ORIGIN;
        this.connectToRoom(
          this.activeRoomId,
          this.activeNickname,
          false,
          DEFAULT_CLOUD_SERVER_ORIGIN,
        );
        return;
      }

      if (
        this.intentionalClose ||
        ev.code === 4404 ||
        ev.code === 4403 ||
        ev.code === 4401
      ) {
        this.teardownAllVoice();
        this.patchState({
          status: 'disconnected',
          snapshot: null,
          secret: null,
        });
        return;
      }

      this.patchState({ status: 'reconnecting' });
      this.reconnectTimer = window.setTimeout(() => {
        if (!this.intentionalClose && this.activeRoomId) {
          this.connectToRoom(this.activeRoomId, this.activeNickname, false);
        }
      }, 2000);
    });
  }

  public leaveRoom(): void {
    this.intentionalClose = true;
    this.activeRoomId = '';
    this.activeServerOverride = '';
    this.autoVoicePromptedRoomId = '';
    this.cleanupSocketOnly();
    this.teardownAllVoice();
    this.patchState({
      status: 'disconnected',
      snapshot: null,
      secret: null,
      error: null,
    });
  }

  public send(msg: ClientToServerMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(msg));
    } catch {
      // Bỏ qua
    }
  }

  private handleServerMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'ROOM_SNAPSHOT': {
        const prevSnap = this.state.snapshot;
        const prevPhase = prevSnap?.phase;
        const prevElim = prevSnap?.recentElimination;
        const prevSpeaker = prevSnap?.currentSpeakerId;
        const nextSnap = msg.snapshot;
        const nextMe =
          nextSnap.players.find((p) => p.id === nextSnap.myPlayerId) ?? null;

        // Hạ nhỏ nhạc nền sảnh ngay khi có bất kỳ ai trong phòng đang bật Mic để nghe rõ giọng nhau
        const anyoneHasMicOn = nextSnap.players.some(
          (p) => p.connected && p.micEnabled && !p.micLocked,
        );
        soundEngine.setVoiceDucking(this.state.voiceJoined || anyoneHasMicOn);

        if (nextSnap.phase === 'RESULT' && nextSnap.revealedPair) {
          const updatedUsed = recordPermanentUsedPair(
            nextSnap.revealedPair.wordA,
            nextSnap.revealedPair.wordB,
          );
          if (prevPhase !== 'RESULT') {
            this.send({ type: 'SYNC_USED_PAIRS', usedPairs: updatedUsed });
          }
        }

        if (!prevElim && nextSnap.recentElimination) {
          soundEngine.playSfx('role_boom');
        } else if (prevPhase !== 'RESULT' && nextSnap.phase === 'RESULT') {
          soundEngine.playSfx('victory');
        } else if (
          nextSnap.phase === 'DISCUSSING' &&
          nextSnap.currentSpeakerId &&
          nextSnap.currentSpeakerId !== prevSpeaker
        ) {
          soundEngine.playSfx('turn_start');
        } else if (
          nextSnap.roundNotice &&
          nextSnap.roundNotice !== prevSnap?.roundNotice
        ) {
          soundEngine.playSfx('tie');
        }

        let nextMicWanted = this.state.localMicWanted;
        if (
          (nextSnap.phase === 'DISCUSSING' &&
            nextSnap.currentSpeakerId === nextSnap.myPlayerId &&
            prevSpeaker !== nextSnap.myPlayerId) ||
          (nextSnap.phase === 'VOTING' &&
            prevPhase !== 'VOTING' &&
            nextMe?.alive) ||
          (nextSnap.phase === 'RESULT' && prevPhase !== 'RESULT')
        ) {
          nextMicWanted = true;
        }

        this.patchState({
          snapshot: nextSnap,
          localMicWanted: nextMicWanted,
        });

        this.reconcileVoicePeersWithSnapshot(nextSnap);
        this.syncLocalMicTrackAndBroadcast(nextSnap);

        // Ngay lần đầu bước vào Sảnh chờ (LOBBY), tự động kích hoạt kết nối Mic để cả nhóm nói chuyện ngay!
        if (
          nextSnap.phase === 'LOBBY' &&
          !this.state.voiceJoined &&
          this.autoVoicePromptedRoomId !== nextSnap.roomId
        ) {
          this.autoVoicePromptedRoomId = nextSnap.roomId;
          void this.joinVoiceChat();
        }
        return;
      }

      case 'YOUR_SECRET': {
        this.patchState({ secret: msg.secret });
        return;
      }

      case 'ROOM_ERROR': {
        this.patchState({ error: msg.message });
        return;
      }

      case 'WEBRTC_SIGNAL': {
        void this.handleIncomingWebRtcSignal(msg.fromPlayerId, msg.payload);
        return;
      }

      case 'VOICE_AUDIO_CHUNK': {
        this.handleIncomingVoiceRelayChunk(
          msg.fromPlayerId,
          msg.sampleRate,
          msg.data,
        );
        return;
      }

      case 'PONG': {
        return;
      }
    }
  }

  // ==================== ĐÀM THOẠI HAI CHIỀU: WEBRTC PERFECT NEGOTIATION + RELAY XUYÊN MẠNG 4G ====================

  public async joinVoiceChat(): Promise<void> {
    this.unlockAudioPlayback();
    if (this.state.voiceJoined && this.localStream) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      this.patchState({
        micPermissionError:
          'Trình duyệt yêu cầu kết nối HTTPS (hoặc ứng dụng APK) để cấp quyền Micro đàm thoại.',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });

      this.localStream = stream;
      this.unlockAudioPlayback();

      this.localMeterCleanup?.();
      this.localMeterCleanup = this.attachSpeechMeter(stream, (speaking) => {
        const effectiveSpeak = speaking && this.state.localMicEffective;
        if (this.state.localSpeaking !== effectiveSpeak) {
          this.patchState({ localSpeaking: effectiveSpeak });
        }
      });

      this.relayCaptureCleanup?.();
      this.relayCaptureCleanup = this.attachRelayVoiceCapture(stream);

      soundEngine.setVoiceDucking(true);
      this.patchState({
        voiceJoined: true,
        localMicWanted: true,
        micPermissionError: null,
      });

      this.syncLocalMicTrackAndBroadcast();

      // Gắn hoặc nâng cấp track âm thanh trên tất cả các PeerConnection hiện có và thương lượng lại ngay
      for (const [peerId, session] of this.peers) {
        await this.attachLocalTracksToPeer(peerId, session);
      }

      if (this.state.snapshot) {
        this.reconcileVoicePeersWithSnapshot(this.state.snapshot);
      }
    } catch {
      this.patchState({
        micPermissionError:
          'Chưa cấp quyền Micro. Hãy bấm nút "🎙️ Kết nối Mic" và chọn Cho phép (Allow) Micro để nói chuyện cùng bạn bè!',
      });
    }
  }

  public leaveVoiceChat(): void {
    this.teardownAllVoice();
    this.send({ type: 'SET_MIC_STATUS', enabled: false });
  }

  public toggleLocalMic(): void {
    this.unlockAudioPlayback();
    if (!this.state.voiceJoined) {
      void this.joinVoiceChat();
      return;
    }
    const me = this.getMyPublicPlayer();
    if (me?.micLocked) {
      return;
    }
    const nextWanted = !this.state.localMicWanted;
    this.patchState({ localMicWanted: nextWanted });
    this.syncLocalMicTrackAndBroadcast();
  }

  public toggleSpeakerMute(): void {
    this.unlockAudioPlayback();
    const nextMuted = !this.state.speakerMuted;
    this.patchState({ speakerMuted: nextMuted });
    this.syncRemoteAudioMuting(this.state.snapshot, nextMuted);
  }

  private getMyPublicPlayer(snap = this.state.snapshot) {
    if (!snap) return null;
    return snap.players.find((p) => p.id === snap.myPlayerId) ?? null;
  }

  private syncLocalMicTrackAndBroadcast(snap = this.state.snapshot): void {
    const me = this.getMyPublicPlayer(snap);
    const lockedByGame = Boolean(me?.micLocked);
    const effective =
      this.state.voiceJoined &&
      Boolean(this.localStream) &&
      this.state.localMicWanted &&
      !lockedByGame;

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = effective;
      }
    }

    if (this.state.localMicEffective !== effective) {
      this.patchState({
        localMicEffective: effective,
        localSpeaking: effective ? this.state.localSpeaking : false,
      });
    }

    // Luôn đồng bộ lên máy chủ khi trạng thái hiển thị của mình trên snapshot chưa khớp
    if (snap && me && me.micEnabled !== effective) {
      this.send({ type: 'SET_MIC_STATUS', enabled: effective });
    }

    this.syncRemoteAudioMuting(snap, this.state.speakerMuted);
  }

  private syncRemoteAudioMuting(
    snap: PublicRoomSnapshot | null,
    speakerMuted: boolean,
  ): void {
    if (!snap) return;
    const now = Date.now();
    for (const p of snap.players) {
      const session = this.peers.get(p.id);
      if (!session) continue;
      session.audioEl.muted = speakerMuted || p.micLocked;
      // Tránh phát chồng tiếng nếu bộ phát chuyển tiếp (relay) đang phát câu nói hiện tại
      session.audioEl.volume =
        now < session.relayPlayingUntilMs ? 0 : 1.0;
    }
  }

  /**
   * Đánh giá bất đối xứng phục vụ RFC 8829 Perfect Negotiation (tránh xung đột Glare khi 2 máy cùng gửi Offer).
   */
  private isPoliteWith(peerId: string): boolean {
    const myId = this.state.snapshot?.myPlayerId ?? '';
    return myId.localeCompare(peerId) > 0;
  }

  private async attachLocalTracksToPeer(
    peerId: string,
    session: PeerSession,
  ): Promise<void> {
    if (!this.localStream) return;
    const audioTrack = this.localStream.getAudioTracks()[0];
    if (!audioTrack) return;

    let attachedOrReplaced = false;
    let needsNegotiation = false;

    const transceivers =
      typeof session.pc.getTransceivers === 'function'
        ? session.pc.getTransceivers()
        : [];
    const audioTransceiver = transceivers.find(
      (t) =>
        t.sender.track?.kind === 'audio' ||
        t.receiver.track?.kind === 'audio',
    );

    if (audioTransceiver) {
      if (audioTransceiver.sender.track !== audioTrack) {
        try {
          await audioTransceiver.sender.replaceTrack(audioTrack);
        } catch {
          // Bỏ qua nếu kết nối đã đóng
        }
      }
      if (audioTransceiver.direction !== 'sendrecv') {
        try {
          audioTransceiver.direction = 'sendrecv';
          needsNegotiation = true;
        } catch {
          // Một số WebView cũ không cho gán direction trực tiếp -> fallback addTrack
        }
      }
      attachedOrReplaced = true;
    }

    if (!attachedOrReplaced) {
      const existingSender = session.pc
        .getSenders()
        .find((s) => s.track === audioTrack || s.track?.kind === 'audio');
      if (existingSender) {
        if (existingSender.track !== audioTrack) {
          try {
            await existingSender.replaceTrack(audioTrack);
          } catch {
            // Bỏ qua
          }
        }
      } else {
        session.pc.addTrack(audioTrack, this.localStream);
        needsNegotiation = true;
      }
    }

    if (needsNegotiation) {
      void this.negotiatePeer(peerId, session);
    }
  }

  private reconcileVoicePeersWithSnapshot(snap: PublicRoomSnapshot): void {
    const activeRemoteIds = new Set(
      snap.players
        .filter((p) => p.id !== snap.myPlayerId && p.connected)
        .map((p) => p.id),
    );

    // Dọn kết nối của người đã rời phòng
    for (const [peerId] of this.peers) {
      if (!activeRemoteIds.has(peerId)) {
        this.closePeer(peerId);
      }
    }

    // Thiết lập kết nối hai chiều ngay cho tất cả người chơi trong phòng (kể cả để NGHE khi mình chưa bật Mic)
    const anyoneElseHasMic = snap.players.some(
      (p) => p.id !== snap.myPlayerId && p.connected && p.micEnabled,
    );
    if (!this.state.voiceJoined && !anyoneElseHasMic) {
      return;
    }

    for (const remoteId of activeRemoteIds) {
      const existed = this.peers.has(remoteId);
      const session = this.getOrCreatePeerSession(remoteId);
      if (this.localStream) {
        void this.attachLocalTracksToPeer(remoteId, session);
      }
      // Máy có ID nhỏ hơn chủ động khởi tạo Offer ban đầu, hoặc bất kỳ máy nào vừa gắn Mic mới
      if (!existed && !this.isPoliteWith(remoteId)) {
        void this.negotiatePeer(remoteId, session);
      }
    }

    this.syncRemoteAudioMuting(snap, this.state.speakerMuted);
  }

  private getOrCreatePeerSession(peerId: string): PeerSession {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.setAttribute('webkit-playsinline', 'true');
    audioEl.volume = 1.0;

    // Bắt buộc gắn thẻ <audio> vào DOM để Android WebView (APK) và iOS Safari phát tiếng ra loa ngoài
    const sink = getOrCreateDomVoiceSink();
    sink?.appendChild(audioEl);

    const remoteStream = new MediaStream();

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    } else if (typeof pc.addTransceiver === 'function') {
      try {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      } catch {
        // Bỏ qua nếu trình duyệt không hỗ trợ addTransceiver
      }
    }

    const session: PeerSession = {
      pc,
      audioEl,
      remoteStream,
      pendingIce: [],
      analyserCleanup: null,
      makingOffer: false,
      ignoreOffer: false,
      isSettingRemoteAnswerPending: false,
      negotiationQueued: false,
      hasRemoteTrack: false,
      lastRealRtcAudioMs: 0,
      relayPlayingUntilMs: 0,
    };

    pc.onnegotiationneeded = () => {
      void this.negotiatePeer(peerId, session);
    };

    pc.onsignalingstatechange = () => {
      if (pc.signalingState === 'stable' && session.negotiationQueued) {
        session.negotiationQueued = false;
        void this.negotiatePeer(peerId, session);
      }
    };

    pc.onicecandidate = (ev) => {
      if (!ev.candidate) return;
      this.send({
        type: 'WEBRTC_SIGNAL',
        toPlayerId: peerId,
        payload: {
          kind: 'ice',
          candidate: ev.candidate.candidate,
          sdpMid: ev.candidate.sdpMid,
          sdpMLineIndex: ev.candidate.sdpMLineIndex,
        },
      });
    };

    const handleConnChange = () => {
      const isConn =
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed';
      this.updatePeerVoiceState(peerId, { connected: isConn });

      if (pc.iceConnectionState === 'failed' && !this.isPoliteWith(peerId)) {
        if (typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
        void this.negotiatePeer(peerId, session);
      }
    };

    pc.onconnectionstatechange = handleConnChange;
    pc.oniceconnectionstatechange = handleConnChange;

    pc.ontrack = (ev) => {
      session.hasRemoteTrack = true;
      const incomingStream = ev.streams && ev.streams[0] ? ev.streams[0] : null;
      if (incomingStream) {
        audioEl.srcObject = incomingStream;
      } else {
        if (!remoteStream.getTracks().some((t) => t.id === ev.track.id)) {
          remoteStream.addTrack(ev.track);
        }
        audioEl.srcObject = remoteStream;
      }

      const activeStream = (audioEl.srcObject as MediaStream) || remoteStream;
      void audioEl.play().catch(() => {});

      session.analyserCleanup?.();
      // Dùng bản clone của track cho AnalyserNode để tránh lỗi WebView Android nuốt luồng <audio>
      let meterStream = activeStream;
      try {
        if (typeof ev.track?.clone === 'function') {
          meterStream = new MediaStream([ev.track.clone()]);
        }
      } catch {
        meterStream = activeStream;
      }

      session.analyserCleanup = this.attachSpeechMeter(
        meterStream,
        (speaking, rawAvg) => {
          if (rawAvg > 6) {
            session.lastRealRtcAudioMs = Date.now();
            if (
              Date.now() >= session.relayPlayingUntilMs &&
              audioEl.volume !== 1.0
            ) {
              audioEl.volume = 1.0;
            }
          }
          const peerPlayer = this.state.snapshot?.players.find(
            (p) => p.id === peerId,
          );
          const allowed =
            speaking &&
            Boolean(peerPlayer?.micEnabled) &&
            !peerPlayer?.micLocked;
          this.updatePeerVoiceState(peerId, {
            connected: true,
            speaking: allowed,
          });
        },
        true,
      );

      this.syncRemoteAudioMuting(this.state.snapshot, this.state.speakerMuted);
    };

    this.peers.set(peerId, session);
    return session;
  }

  private async negotiatePeer(
    peerId: string,
    session: PeerSession,
  ): Promise<void> {
    if (
      session.makingOffer ||
      session.isSettingRemoteAnswerPending ||
      session.pc.signalingState !== 'stable'
    ) {
      session.negotiationQueued = true;
      return;
    }

    try {
      session.makingOffer = true;
      const offer = await session.pc.createOffer({
        offerToReceiveAudio: true,
      });
      if (session.pc.signalingState !== 'stable') {
        session.negotiationQueued = true;
        return;
      }
      await session.pc.setLocalDescription(offer);
      const sdp = session.pc.localDescription?.sdp ?? offer.sdp;
      if (sdp) {
        this.send({
          type: 'WEBRTC_SIGNAL',
          toPlayerId: peerId,
          payload: { kind: 'offer', sdp },
        });
      }
    } catch {
      // Sẽ tự thử lại khi trạng thái ổn định
    } finally {
      session.makingOffer = false;
    }
  }

  private async handleIncomingWebRtcSignal(
    fromPlayerId: string,
    payload: WebRtcSignalPayload,
  ): Promise<void> {
    const session = this.getOrCreatePeerSession(fromPlayerId);
    const { pc } = session;

    try {
      if (payload.kind === 'offer') {
        const readyForOffer =
          !session.makingOffer &&
          (pc.signalingState === 'stable' ||
            session.isSettingRemoteAnswerPending);
        const offerCollision = !readyForOffer;
        const polite = this.isPoliteWith(fromPlayerId);

        session.ignoreOffer = !polite && offerCollision;
        if (session.ignoreOffer) {
          return;
        }

        if (offerCollision) {
          try {
            await pc.setLocalDescription({ type: 'rollback' });
          } catch {
            // Trình duyệt tự xử lý rollback trong setRemoteDescription
          }
        }

        if (this.localStream) {
          await this.attachLocalTracksToPeer(fromPlayerId, session);
        }

        await pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
        await this.flushPendingIce(session);

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        const sdp = pc.localDescription?.sdp ?? answer.sdp;
        if (sdp) {
          this.send({
            type: 'WEBRTC_SIGNAL',
            toPlayerId: fromPlayerId,
            payload: { kind: 'answer', sdp },
          });
        }
        return;
      }

      if (payload.kind === 'answer') {
        if (session.ignoreOffer || pc.signalingState !== 'have-local-offer') {
          return;
        }
        session.isSettingRemoteAnswerPending = true;
        try {
          await pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp });
        } finally {
          session.isSettingRemoteAnswerPending = false;
        }
        await this.flushPendingIce(session);
        if (
          session.negotiationQueued &&
          (pc.signalingState as RTCSignalingState) === 'stable'
        ) {
          session.negotiationQueued = false;
          void this.negotiatePeer(fromPlayerId, session);
        }
        return;
      }

      if (payload.kind === 'ice') {
        if (session.ignoreOffer) return;
        const candidateInit: RTCIceCandidateInit = {
          candidate: payload.candidate,
          sdpMid: payload.sdpMid,
          sdpMLineIndex: payload.sdpMLineIndex,
        };
        if (pc.remoteDescription && pc.remoteDescription.type) {
          await pc.addIceCandidate(candidateInit);
        } else {
          session.pendingIce.push(candidateInit);
        }
      }
    } catch {
      // Bỏ qua gói ICE/SDP trễ
    }
  }

  private async flushPendingIce(session: PeerSession): Promise<void> {
    while (session.pendingIce.length > 0) {
      const next = session.pendingIce.shift();
      if (next) {
        try {
          await session.pc.addIceCandidate(next);
        } catch {
          // Bỏ qua
        }
      }
    }
  }

  // ==================== KÊNH THOẠI DỰ PHÒNG G.711 µ-LAW QUA WEBSOCKET (XUYÊN MỌI NAT 4G/5G) ====================

  private attachRelayVoiceCapture(stream: MediaStream): (() => void) | null {
    try {
      const ctx = this.ensureVoiceAudioContext();
      if (!ctx || typeof ctx.createScriptProcessor !== 'function') return null;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const muteSink = ctx.createGain();
      muteSink.gain.value = 0;

      source.connect(processor);
      processor.connect(muteSink);
      muteSink.connect(ctx.destination);

      let pending = new Float32Array(0);
      let hangoverFrames = 0;

      processor.onaudioprocess = (ev) => {
        if (
          !this.state.localMicEffective ||
          !this.ws ||
          this.ws.readyState !== WebSocket.OPEN
        ) {
          if (pending.length > 0) pending = new Float32Array(0);
          hangoverFrames = 0;
          return;
        }

        const snap = this.state.snapshot;
        if (!snap) return;
        const otherConnected = snap.players.filter(
          (p) => p.id !== snap.myPlayerId && p.connected,
        );
        if (otherConnected.length === 0) return;

        const inputData = ev.inputBuffer.getChannelData(0);
        const downsampled = downsampleFloat32(
          inputData,
          ev.inputBuffer.sampleRate,
          VOICE_RELAY_SAMPLE_RATE,
        );
        if (downsampled.length === 0) return;

        const merged = new Float32Array(pending.length + downsampled.length);
        merged.set(pending, 0);
        merged.set(downsampled, pending.length);

        let offset = 0;
        while (offset + VOICE_RELAY_FRAME_SAMPLES <= merged.length) {
          const frame = merged.subarray(
            offset,
            offset + VOICE_RELAY_FRAME_SAMPLES,
          );
          offset += VOICE_RELAY_FRAME_SAMPLES;

          const rms = computeRmsEnergy(frame);
          if (rms >= RELAY_VAD_RMS_THRESHOLD) {
            hangoverFrames = RELAY_VAD_HANGOVER_FRAMES;
          } else if (hangoverFrames > 0) {
            hangoverFrames -= 1;
          } else {
            continue;
          }

          // Tránh tràn hàng đợi nếu mạng đang nghẽn nặng
          if (this.ws.bufferedAmount > 96_000) {
            continue;
          }

          const encoded = encodeMuLawBase64(frame);
          this.relaySeq = (this.relaySeq + 1) % 1_000_000;
          this.send({
            type: 'VOICE_AUDIO_CHUNK',
            seq: this.relaySeq,
            sampleRate: VOICE_RELAY_SAMPLE_RATE,
            data: encoded,
          });
        }

        pending =
          offset < merged.length
            ? merged.slice(offset)
            : new Float32Array(0);
      };

      return () => {
        processor.onaudioprocess = null;
        try {
          source.disconnect();
          processor.disconnect();
          muteSink.disconnect();
        } catch {
          // Bỏ qua
        }
      };
    } catch {
      return null;
    }
  }

  private handleIncomingVoiceRelayChunk(
    fromPlayerId: string,
    sampleRate: number,
    base64Data: string,
  ): void {
    const snap = this.state.snapshot;
    if (!snap || fromPlayerId === snap.myPlayerId) return;

    const sender = snap.players.find((p) => p.id === fromPlayerId);
    if (!sender || sender.micLocked) return;

    // Luôn hiển thị hiệu ứng sóng âm người đang nói trên giao diện sảnh chờ
    this.markRelayPeerSpeaking(fromPlayerId);

    if (this.state.speakerMuted) return;

    const session = this.peers.get(fromPlayerId);
    const nowMs = Date.now();
    // Chỉ bỏ qua kênh Relay khi WebRTC P2P đã CHỨNG MINH thực sự đang phát âm thanh giải mã ra loa!
    const rtcProvenActive = Boolean(
      session &&
        !session.audioEl.paused &&
        nowMs >= session.relayPlayingUntilMs &&
        nowMs - session.lastRealRtcAudioMs < 2200,
    );
    if (rtcProvenActive) {
      return;
    }

    const ctx = this.ensureVoiceAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const pcm = decodeMuLawBase64(base64Data);
    if (pcm.length === 0) return;

    const validRate =
      sampleRate >= 8000 && sampleRate <= 24000
        ? sampleRate
        : VOICE_RELAY_SAMPLE_RATE;

    try {
      const audioBuf = ctx.createBuffer(1, pcm.length, validRate);
      const ch = audioBuf.getChannelData(0);
      // Khuếch đại nhẹ 1.25x qua bộ nén (DynamicsCompressor) để nghe trên loa thoại điện thoại to và rõ
      for (let i = 0; i < pcm.length; i++) {
        ch[i] = Math.max(-1, Math.min(1, pcm[i] * 1.25));
      }

      const nowSec = ctx.currentTime;
      let startAt = this.relayNextPlayTime.get(fromPlayerId) ?? 0;
      if (startAt < nowSec) {
        // Đệm 75ms ở đầu câu nói giúp các gói 100ms nối đuôi mượt không bị khựng tiếng
        startAt = nowSec + 0.075;
      } else if (startAt > nowSec + 0.6) {
        // Chống trễ tích lũy nếu mạng vừa giật cục
        startAt = nowSec + 0.09;
      }

      const endAt = startAt + audioBuf.duration;
      this.relayNextPlayTime.set(fromPlayerId, endAt);

      if (session) {
        session.relayPlayingUntilMs =
          nowMs + Math.ceil((endAt - nowSec) * 1000) + 180;
        session.audioEl.volume = 0;
      }

      const bufSource = ctx.createBufferSource();
      bufSource.buffer = audioBuf;
      bufSource.connect(this.voiceCompressor ?? ctx.destination);
      bufSource.onended = () => {
        if (session && Date.now() >= session.relayPlayingUntilMs - 30) {
          session.audioEl.volume = 1.0;
        }
      };
      bufSource.start(startAt);
    } catch {
      // Bỏ qua nếu AudioContext chưa sẵn sàng
    }
  }

  private markRelayPeerSpeaking(peerId: string): void {
    this.updatePeerVoiceState(peerId, { connected: true, speaking: true });
    const prevTimer = this.relaySpeakingTimers.get(peerId);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }
    const timer = window.setTimeout(() => {
      this.relaySpeakingTimers.delete(peerId);
      this.updatePeerVoiceState(peerId, { speaking: false });
    }, 280);
    this.relaySpeakingTimers.set(peerId, timer);
  }

  private updatePeerVoiceState(
    peerId: string,
    patch: Partial<VoicePeerState>,
  ): void {
    const prev = this.state.peerVoice[peerId] ?? {
      connected: false,
      speaking: false,
    };
    const next = { ...prev, ...patch };
    if (prev.connected === next.connected && prev.speaking === next.speaking) {
      return;
    }
    this.patchState({
      peerVoice: {
        ...this.state.peerVoice,
        [peerId]: next,
      },
    });
  }

  private attachSpeechMeter(
    stream: MediaStream,
    onSpeakingChange: (speaking: boolean, rawAvg: number) => void,
    pullThroughZeroGain = false,
  ): (() => void) | null {
    try {
      const ctx = this.ensureVoiceAudioContext();
      if (!ctx) return null;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      let silentPull: GainNode | null = null;
      if (pullThroughZeroGain) {
        silentPull = ctx.createGain();
        silentPull.gain.value = 0;
        analyser.connect(silentPull);
        silentPull.connect(ctx.destination);
      }

      const buf = new Uint8Array(analyser.frequencyBinCount);
      let lastSpeaking = false;

      const timer = window.setInterval(() => {
        analyser.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          sum += buf[i];
        }
        const avg = sum / buf.length;
        const isSpeaking = avg > 12;
        if (isSpeaking !== lastSpeaking || avg > 6) {
          lastSpeaking = isSpeaking;
          onSpeakingChange(isSpeaking, avg);
        }
      }, 150);

      return () => {
        window.clearInterval(timer);
        try {
          source.disconnect();
          analyser.disconnect();
          silentPull?.disconnect();
        } catch {
          // Bỏ qua
        }
      };
    } catch {
      return null;
    }
  }

  private closePeer(peerId: string): void {
    const speakTimer = this.relaySpeakingTimers.get(peerId);
    if (speakTimer !== undefined) {
      window.clearTimeout(speakTimer);
      this.relaySpeakingTimers.delete(peerId);
    }
    this.relayNextPlayTime.delete(peerId);

    const session = this.peers.get(peerId);
    if (!session) return;
    session.analyserCleanup?.();
    try {
      for (const t of session.remoteStream.getTracks()) {
        t.stop();
      }
    } catch {
      // Bỏ qua
    }
    session.audioEl.pause();
    session.audioEl.srcObject = null;
    session.audioEl.remove();
    try {
      session.pc.close();
    } catch {
      // Bỏ qua
    }
    this.peers.delete(peerId);
    const nextMap = { ...this.state.peerVoice };
    delete nextMap[peerId];
    this.patchState({ peerVoice: nextMap });
  }

  private teardownAllVoice(): void {
    for (const [peerId] of this.peers) {
      this.closePeer(peerId);
    }
    for (const [, timer] of this.relaySpeakingTimers) {
      window.clearTimeout(timer);
    }
    this.relaySpeakingTimers.clear();
    this.relayNextPlayTime.clear();

    this.relayCaptureCleanup?.();
    this.relayCaptureCleanup = null;

    this.localMeterCleanup?.();
    this.localMeterCleanup = null;

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }

    soundEngine.setVoiceDucking(false);
    this.patchState({
      voiceJoined: false,
      localMicEffective: false,
      localSpeaking: false,
      peerVoice: {},
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'PING' });
    }, 20_000);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private cleanupSocketOnly(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client closed');
      } catch {
        // Bỏ qua
      }
      this.ws = null;
    }
  }
}

export const onlineRoomController = new OnlineRoomController();
