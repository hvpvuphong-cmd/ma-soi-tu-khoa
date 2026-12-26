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
  DEFAULT_CLOUD_SERVER_ORIGIN,
  getConfiguredApiBaseUrl,
  isCapacitorNativeAndroid,
} from './apiOrigin';
import { soundEngine } from './soundService';

const CLIENT_TOKEN_KEY = 'masoi_online_token_v1';
const PLAYER_NAME_KEY = 'masoi_online_name_v1';
const CUSTOM_SERVER_KEY = 'masoi_online_server_v1';

const RTC_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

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
  pendingIce: RTCIceCandidateInit[];
  analyserCleanup: (() => void) | null;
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

export class OnlineRoomController {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private intentionalClose = false;
  private activeRoomId = '';
  private activeNickname = '';
  private activeServerOverride = '';

  private localStream: MediaStream | null = null;
  private localMeterCleanup: (() => void) | null = null;
  private peers = new Map<string, PeerSession>();
  private meterCtx: AudioContext | null = null;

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
    saveOnlineNickname(trimmedName);

    let targetBase = resolveHttpBase();
    if (!targetBase) {
      this.patchState({
        status: 'disconnected',
        error:
          'Bản APK chưa có địa chỉ máy chủ Online. Hãy mở mục "Cài đặt địa chỉ máy chủ Online" bên dưới và nhập link Cloudflare Worker (https://...workers.dev) hoặc IP Wi-Fi máy chủ (VD: http://192.168.1.155:8788).',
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
        // Nếu địa chỉ tùy chỉnh hoặc máy chủ cục bộ 127.0.0.1 đang tắt -> tự chuyển mượt sang đám mây Cloudflare!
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

      // Nếu đang mở trên localhost mà cổng cục bộ tắt khi bấm "Vào phòng" -> tự chuyển sang đám mây Cloudflare ngay!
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

      if (this.intentionalClose || ev.code === 4404 || ev.code === 4403 || ev.code === 4401) {
        this.teardownAllVoice();
        this.patchState({
          status: 'disconnected',
          snapshot: null,
          secret: null,
        });
        return;
      }

      // Tự động kết nối lại khi mạng chập chờn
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

        // Khóa vĩnh viễn cặp từ vừa chơi xong trên thiết bị ngay khi ván Online kết thúc (RESULT)
        if (nextSnap.phase === 'RESULT' && nextSnap.revealedPair) {
          const updatedUsed = recordPermanentUsedPair(
            nextSnap.revealedPair.wordA,
            nextSnap.revealedPair.wordB,
          );
          if (prevPhase !== 'RESULT') {
            this.send({ type: 'SYNC_USED_PAIRS', usedPairs: updatedUsed });
          }
        }

        // Hiệu ứng âm thanh theo đúng sự kiện chuyển pha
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

        // Tự động bật Mic khi:
        // 1. Tới đúng lượt nói của mình ở pha DISCUSSING
        // 2. Bước vào Phòng Bình Chọn (VOTING) mà mình còn sống -> Tất cả Mic người chơi còn sống đều bật!
        // 3. Kết thúc ván sang RESULT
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

      case 'PONG': {
        return;
      }
    }
  }

  // ==================== ĐÀM THOẠI MIC WEBRTC & TỰ KHÓA MIC KHI BỊ LOẠI ====================

  public async joinVoiceChat(): Promise<void> {
    if (this.state.voiceJoined && this.localStream) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      this.patchState({
        micPermissionError:
          'Trình duyệt yêu cầu kết nối HTTPS (hoặc localhost) để cấp quyền Micro đàm thoại.',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      this.localStream = stream;
      this.localMeterCleanup = this.attachSpeechMeter(stream, (speaking) => {
        if (this.state.localSpeaking !== speaking) {
          this.patchState({
            localSpeaking: speaking && this.state.localMicEffective,
          });
        }
      });

      soundEngine.setVoiceDucking(true);
      this.patchState({
        voiceJoined: true,
        localMicWanted: true,
        micPermissionError: null,
      });

      this.syncLocalMicTrackAndBroadcast();

      // Gắn track âm thanh vào các kết nối peer hiện có và khởi tạo kết nối mới
      for (const [, session] of this.peers) {
        for (const track of stream.getAudioTracks()) {
          session.pc.addTrack(track, stream);
        }
      }

      if (this.state.snapshot) {
        this.reconcileVoicePeersWithSnapshot(this.state.snapshot, true);
      }
    } catch {
      this.patchState({
        micPermissionError:
          'Chưa được cấp quyền Micro. Hãy bấm cho phép Micro trên trình duyệt / cài đặt Android!',
      });
    }
  }

  public leaveVoiceChat(): void {
    this.teardownAllVoice();
    this.send({ type: 'SET_MIC_STATUS', enabled: false });
  }

  public toggleLocalMic(): void {
    if (!this.state.voiceJoined) {
      void this.joinVoiceChat();
      return;
    }
    const me = this.getMyPublicPlayer();
    if (me?.micLocked) {
      // Đang bị khóa Mic (chưa tới lượt nói hoặc đã bị loại) -> không cho bật!
      return;
    }
    const nextWanted = !this.state.localMicWanted;
    this.patchState({ localMicWanted: nextWanted });
    this.syncLocalMicTrackAndBroadcast();
  }

  public toggleSpeakerMute(): void {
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

    if (me && me.micEnabled !== effective) {
      this.send({ type: 'SET_MIC_STATUS', enabled: effective });
    }

    this.syncRemoteAudioMuting(snap, this.state.speakerMuted);
  }

  private syncRemoteAudioMuting(
    snap: PublicRoomSnapshot | null,
    speakerMuted: boolean,
  ): void {
    if (!snap) return;
    for (const p of snap.players) {
      const session = this.peers.get(p.id);
      if (!session) continue;
      // Khóa kép: bất kỳ ai đang bị khóa Mic (chưa tới lượt nói hoặc đã bị loại) đều bị ngắt tiếng đầu thu!
      session.audioEl.muted = speakerMuted || p.micLocked;
    }
  }

  private reconcileVoicePeersWithSnapshot(
    snap: PublicRoomSnapshot,
    forceOfferAll = false,
  ): void {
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

    if (!this.state.voiceJoined) return;

    for (const remoteId of activeRemoteIds) {
      const existed = this.peers.has(remoteId);
      const session = this.getOrCreatePeerSession(remoteId);
      const shouldInitiate =
        forceOfferAll || (!existed && snap.myPlayerId < remoteId);
      if (shouldInitiate && session.pc.signalingState === 'stable') {
        void this.createAndSendOffer(remoteId, session);
      }
    }

    this.syncRemoteAudioMuting(snap, this.state.speakerMuted);
  }

  private getOrCreatePeerSession(peerId: string): PeerSession {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: RTC_ICE_SERVERS });
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.setAttribute('playsinline', 'true');

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    const session: PeerSession = {
      pc,
      audioEl,
      pendingIce: [],
      analyserCleanup: null,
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

    pc.onconnectionstatechange = () => {
      const isConn =
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected';
      this.updatePeerVoiceState(peerId, { connected: isConn });
    };

    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (!remoteStream) return;
      audioEl.srcObject = remoteStream;
      void audioEl.play().catch(() => {});

      session.analyserCleanup?.();
      session.analyserCleanup = this.attachSpeechMeter(
        remoteStream,
        (speaking) => {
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
      );

      this.syncRemoteAudioMuting(this.state.snapshot, this.state.speakerMuted);
    };

    this.peers.set(peerId, session);
    return session;
  }

  private async createAndSendOffer(
    peerId: string,
    session: PeerSession,
  ): Promise<void> {
    try {
      const offer = await session.pc.createOffer({
        offerToReceiveAudio: true,
      });
      await session.pc.setLocalDescription(offer);
      if (offer.sdp) {
        this.send({
          type: 'WEBRTC_SIGNAL',
          toPlayerId: peerId,
          payload: { kind: 'offer', sdp: offer.sdp },
        });
      }
    } catch {
      // Bỏ qua lỗi thương lượng tạm thời
    }
  }

  private async handleIncomingWebRtcSignal(
    fromPlayerId: string,
    payload: WebRtcSignalPayload,
  ): Promise<void> {
    // Kể cả khi người dùng chưa bật mic nói, vẫn nhận kết nối để NGHE bạn bè trong phòng nói chuyện!
    const session = this.getOrCreatePeerSession(fromPlayerId);
    const { pc } = session;

    try {
      if (payload.kind === 'offer') {
        await pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
        await this.flushPendingIce(session);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (answer.sdp) {
          this.send({
            type: 'WEBRTC_SIGNAL',
            toPlayerId: fromPlayerId,
            payload: { kind: 'answer', sdp: answer.sdp },
          });
        }
        return;
      }

      if (payload.kind === 'answer') {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp });
          await this.flushPendingIce(session);
        }
        return;
      }

      if (payload.kind === 'ice') {
        const candidateInit: RTCIceCandidateInit = {
          candidate: payload.candidate,
          sdpMid: payload.sdpMid,
          sdpMLineIndex: payload.sdpMLineIndex,
        };
        if (pc.remoteDescription) {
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
    onSpeakingChange: (speaking: boolean) => void,
  ): (() => void) | null {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.meterCtx) {
        this.meterCtx = new AudioCtx();
      }
      if (this.meterCtx.state === 'suspended') {
        void this.meterCtx.resume().catch(() => {});
      }
      const source = this.meterCtx.createMediaStreamSource(stream);
      const analyser = this.meterCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const buf = new Uint8Array(analyser.frequencyBinCount);
      let lastSpeaking = false;

      const timer = window.setInterval(() => {
        analyser.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          sum += buf[i];
        }
        const avg = sum / buf.length;
        const isSpeaking = avg > 16;
        if (isSpeaking !== lastSpeaking) {
          lastSpeaking = isSpeaking;
          onSpeakingChange(isSpeaking);
        }
      }, 180);

      return () => {
        window.clearInterval(timer);
        try {
          source.disconnect();
        } catch {
          // Bỏ qua
        }
      };
    } catch {
      return null;
    }
  }

  private closePeer(peerId: string): void {
    const session = this.peers.get(peerId);
    if (!session) return;
    session.analyserCleanup?.();
    session.audioEl.pause();
    session.audioEl.srcObject = null;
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
