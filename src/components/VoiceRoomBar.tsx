import { useState } from 'react';
import type { PublicRoomSnapshot } from '../core/onlineTypes';
import type { VoicePeerState } from '../services/onlineRoomClient';

export interface VoiceRoomBarProps {
  snapshot: PublicRoomSnapshot;
  voiceJoined: boolean;
  localMicEffective: boolean;
  localSpeaking: boolean;
  speakerMuted: boolean;
  micPermissionError: string | null;
  peerVoice: Readonly<Record<string, VoicePeerState>>;
  onJoinVoice: () => void;
  onToggleMic: () => void;
  onToggleSpeaker: () => void;
}

export function VoiceRoomBar({
  snapshot,
  voiceJoined,
  localMicEffective,
  localSpeaking,
  speakerMuted,
  micPermissionError,
  peerVoice,
  onJoinVoice,
  onToggleMic,
  onToggleSpeaker,
}: VoiceRoomBarProps) {
  const [copied, setCopied] = useState(false);

  const me =
    snapshot.players.find((p) => p.id === snapshot.myPlayerId) ?? null;
  const lockReason = me?.micLockReason ?? 'NONE';
  const micLocked = Boolean(me?.micLocked);

  const handleCopyRoomId = async () => {
    try {
      await navigator.clipboard.writeText(snapshot.roomId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Bỏ qua
    }
  };

  let lockBadgeText = '🔒 Khóa Mic';
  if (lockReason === 'ELIMINATED') {
    lockBadgeText = '🔒 Đã loại • Ngắt Mic';
  } else if (lockReason === 'WAIT_YOUR_TURN') {
    lockBadgeText = '🔇 Chờ tới lượt nói';
  } else if (lockReason === 'DISTRIBUTING') {
    lockBadgeText = '🔇 Đang xem từ';
  }

  return (
    <section
      aria-label="Phòng thoại Mic và Mã phòng"
      className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => void handleCopyRoomId()}
          className="flex min-h-[48px] items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 text-left transition-colors hover:bg-amber-500/25"
        >
          <div>
            <p className="text-[10px] font-bold tracking-wider text-amber-200 uppercase">
              ID Phòng ({copied ? 'Đã chép!' : 'Chạm để chép'})
            </p>
            <p
              data-testid="online-room-id"
              className="font-mono text-base font-extrabold tracking-widest text-amber-300"
            >
              {snapshot.roomId}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5">
          {!voiceJoined ? (
            <button
              type="button"
              data-testid="join-voice-button"
              onClick={onJoinVoice}
              className="flex min-h-[48px] animate-pulse items-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 text-xs font-extrabold text-slate-950 shadow-sm transition-colors hover:bg-emerald-300"
            >
              <span>🎙️ Bật Mic nói chuyện</span>
            </button>
          ) : micLocked ? (
            <div
              data-testid="mic-locked-badge"
              className="flex min-h-[48px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/90 px-3 text-xs font-extrabold text-slate-300"
            >
              <span>{lockBadgeText}</span>
            </div>
          ) : (
            <button
              type="button"
              data-testid="toggle-mic-button"
              onClick={onToggleMic}
              className={`flex min-h-[48px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-extrabold transition-all ${
                localMicEffective
                  ? localSpeaking
                    ? 'border-emerald-300 bg-emerald-500/30 text-emerald-100 ring-2 ring-emerald-400/50'
                    : 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
            >
              <span>{localMicEffective ? '🎙️ Mic BẬT' : '🔇 Mic TẮT'}</span>
            </button>
          )}

          <button
            type="button"
            aria-label={speakerMuted ? 'Bật loa' : 'Tắt loa'}
            onClick={onToggleSpeaker}
            className={`flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border px-2.5 text-xs font-bold ${
              speakerMuted
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            {speakerMuted ? '🔇 Tắt loa' : '🔊 Loa BẬT'}
          </button>
        </div>
      </div>

      {snapshot.phase === 'LOBBY' && !micPermissionError && (
        <p className="text-[11px] font-medium text-slate-300">
          {voiceJoined && localMicEffective
            ? '🟢 Mic & Loa sảnh đang bật — cả nhóm có thể trò chuyện trực tiếp trước khi vào ván!'
            : '🔊 Loa sảnh đang bật để nghe bạn bè — chạm "Bật Mic" để nói chuyện cùng cả phòng.'}
        </p>
      )}

      {micPermissionError && (
        <p className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200">
          {micPermissionError}
        </p>
      )}

      {/* Danh sách trạng thái Mic trực quan */}
      <div className="flex flex-wrap gap-1.5 pt-0.5">
        {snapshot.players.map((p) => {
          const isMe = p.id === snapshot.myPlayerId;
          const isTurnSpeaker =
            snapshot.phase === 'DISCUSSING' &&
            snapshot.currentSpeakerId === p.id;
          const speaking = isMe
            ? localSpeaking && localMicEffective
            : Boolean(peerVoice[p.id]?.speaking) &&
              p.micEnabled &&
              !p.micLocked;

          return (
            <span
              key={p.id}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-all ${
                !p.connected
                  ? 'border-slate-800 bg-slate-950 text-slate-500'
                  : p.micLockReason === 'ELIMINATED'
                    ? 'border-rose-500/30 bg-rose-950/40 text-rose-300 line-through'
                    : isTurnSpeaker
                      ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                      : speaking
                        ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                        : !p.micLocked && p.micEnabled
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                          : 'border-slate-800 bg-slate-950/80 text-slate-400'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  !p.connected
                    ? 'bg-slate-600'
                    : p.micLockReason === 'ELIMINATED'
                      ? 'bg-rose-500'
                      : speaking
                        ? 'animate-ping bg-emerald-300'
                        : !p.micLocked && p.micEnabled
                          ? 'bg-emerald-400'
                          : 'bg-slate-600'
                }`}
              />
              <span className="max-w-[100px] truncate">
                {p.name}
                {isMe ? ' (Bạn)' : ''}
              </span>
            </span>
          );
        })}
      </div>
    </section>
  );
}
