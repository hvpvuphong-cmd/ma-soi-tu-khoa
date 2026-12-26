import { useEffect, useState, type FormEvent } from 'react';
import { CountdownClock } from '../components/CountdownClock';
import { EliminationRevealModal } from '../components/EliminationRevealModal';
import { HoldToRevealCard } from '../components/HoldToRevealCard';
import { VoiceRoomBar } from '../components/VoiceRoomBar';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  validateRoleConfig,
} from '../core/roleBalance';
import {
  BLANK_VOTE_TARGET,
  GAME_THEMES,
  TURN_DURATION_SECONDS,
  VOTE_DURATION_SECONDS,
  type Difficulty,
  type Phase,
  type Role,
} from '../core/types';
import { DEFAULT_CLOUD_SERVER_ORIGIN } from '../services/apiOrigin';
import {
  getSavedOnlineNickname,
  getSavedServerOrigin,
  onlineRoomController,
  saveCustomServerOrigin,
  type OnlineClientState,
} from '../services/onlineRoomClient';
import { RANDOM_THEME_OPTION } from '../services/pairService';
import { soundEngine } from '../services/soundService';

export interface OnlineRoomScreenProps {
  onBackToLocalMode: () => void;
}

const ROLE_BADGES: Record<Role, { label: string; cls: string }> = {
  civilian: {
    label: 'Dân thường',
    cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
  },
  wolf: {
    label: 'Sói',
    cls: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
  },
  white: {
    label: 'Mũ trắng',
    cls: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-200',
  },
};

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  de: 'Dễ',
  trung_binh: 'Trung bình',
  kho: 'Khó',
};

export function OnlineRoomScreen({
  onBackToLocalMode,
}: OnlineRoomScreenProps) {
  const [client, setClient] = useState<OnlineClientState>(() =>
    onlineRoomController.getState(),
  );
  const [nickname, setNickname] = useState<string>(() =>
    getSavedOnlineNickname(),
  );
  const [joinCode, setJoinCode] = useState('');
  const [serverUrl, setServerUrl] = useState<string>(() =>
    getSavedServerOrigin(),
  );
  const [showServerBox, setShowServerBox] = useState<boolean>(false);
  const [selectedVoteId, setSelectedVoteId] = useState<string | null>(null);
  const [submittedVoteId, setSubmittedVoteId] = useState<string | null>(null);
  const [localSawWord, setLocalSawWord] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  useEffect(() => {
    return onlineRoomController.subscribe((nextState) => {
      setClient(nextState);
      if (nextState.error?.includes('Cài đặt địa chỉ máy chủ Online')) {
        setShowServerBox(true);
      }
    });
  }, []);

  const snap = client.snapshot;

  // Điều phối ngữ cảnh Âm thanh chính xác:
  // - Công bố vai trò: 'reveal' (cao trào kịch tính nhất)
  // - Phòng Bình Chọn: 'voting' (nhạc trống trận kịch tính)
  // - Lúc đang chơi theo lượt & xem từ: 'silent' (KHÔNG có nhạc nền lúc chơi)
  // - Sảnh chờ & Kết quả: 'lobby'
  useEffect(() => {
    if (!snap) {
      soundEngine.setScene('lobby');
      return;
    }
    if (snap.recentElimination) {
      soundEngine.setScene('reveal');
      return;
    }
    if (snap.phase === 'VOTING') {
      soundEngine.setScene('voting');
      return;
    }
    if (snap.phase === 'DISCUSSING' || snap.phase === 'DISTRIBUTING') {
      soundEngine.setScene('silent');
      return;
    }
    soundEngine.setScene('lobby');
  }, [snap]);

  useEffect(() => {
    setSelectedVoteId(null);
    setSubmittedVoteId(null);
  }, [snap?.phase, snap?.roundNumber, snap?.voteAttempt]);

  useEffect(() => {
    if (snap?.phase === 'DISTRIBUTING') {
      setLocalSawWord(false);
    }
  }, [snap?.phase, snap?.roundNumber]);

  const handleCreateRoom = async () => {
    if (serverUrl.trim()) {
      saveCustomServerOrigin(serverUrl);
    }
    soundEngine.playSfx('tap');
    await onlineRoomController.createRoomAndConnect(nickname);
  };

  const handleJoinRoom = (e: FormEvent) => {
    e.preventDefault();
    if (serverUrl.trim()) {
      saveCustomServerOrigin(serverUrl);
    }
    soundEngine.playSfx('tap');
    onlineRoomController.connectToRoom(joinCode, nickname, false);
  };

  if (!snap) {
    const busy = client.status === 'connecting';

    return (
      <div className="space-y-4 pb-6" data-testid="online-entry-screen">
        <header className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold tracking-wider text-emerald-300 uppercase">
                Nhiều điện thoại • Có Mic
              </span>
              <h1 className="text-2xl font-extrabold text-slate-50">
                Phòng Online Bạn Bè
              </h1>
            </div>
            <button
              type="button"
              onClick={onBackToLocalMode}
              className="min-h-[48px] rounded-xl border border-slate-700 bg-slate-800 px-3.5 text-xs font-bold text-slate-200 hover:border-slate-500"
            >
              ← Chế độ 1 máy
            </button>
          </div>
          <p className="text-xs leading-relaxed text-slate-300">
            Mỗi người nói 2 lượt × 40 giây (tới lượt ai mới mở Mic người đó),
            xong 2 lượt cả phòng cùng mở Mic bình chọn trong 3 phút!
          </p>
        </header>

        {client.error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/50 bg-rose-500/15 p-3.5 text-xs font-semibold text-rose-200"
          >
            {client.error}
          </div>
        )}

        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
          <label
            htmlFor="online-nickname-input"
            className="block text-sm font-bold text-slate-100"
          >
            1. Tên hiển thị của bạn trong phòng
          </label>
          <input
            id="online-nickname-input"
            data-testid="online-nickname-input"
            type="text"
            maxLength={24}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="VD: Minh, Linh, Tuấn..."
            className="min-h-[50px] w-full rounded-xl border border-slate-700 bg-slate-950 px-4 text-base font-semibold text-slate-100 placeholder:font-normal placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
          />
        </section>

        <section className="space-y-3 rounded-2xl border border-amber-400/30 bg-slate-900/85 p-4">
          <div>
            <h2 className="text-sm font-bold text-amber-200">
              2A. Bạn là Chủ phòng?
            </h2>
            <p className="text-xs text-slate-300">
              Tạo phòng mới và gửi mã 6 chữ số cho cả nhóm
            </p>
          </div>
          <button
            type="button"
            data-testid="create-online-room-button"
            disabled={busy || !nickname.trim()}
            onClick={() => void handleCreateRoom()}
            className="min-h-[54px] w-full rounded-2xl bg-amber-400 px-5 text-base font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:bg-amber-300 disabled:opacity-40"
          >
            {busy ? 'Đang kết nối phòng...' : 'Tạo phòng mới (Lấy ID phòng)'}
          </button>
        </section>

        <form
          onSubmit={handleJoinRoom}
          className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/85 p-4"
        >
          <div>
            <h2 className="text-sm font-bold text-slate-100">
              2B. Tham gia phòng của bạn bè
            </h2>
            <p className="text-xs text-slate-300">
              Nhập mã ID phòng 6 chữ số do chủ phòng cung cấp
            </p>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              data-testid="join-room-code-input"
              value={joinCode}
              onChange={(e) =>
                setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))
              }
              placeholder="Nhập 6 số (VD: 482915)"
              aria-label="Nhập mã ID phòng 6 chữ số"
              className="min-h-[52px] min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-4 font-mono text-base font-extrabold tracking-widest text-amber-300 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none"
            />
            <button
              type="submit"
              data-testid="join-online-room-button"
              disabled={busy || !nickname.trim() || joinCode.length !== 6}
              className="min-h-[52px] shrink-0 rounded-xl bg-emerald-400 px-5 text-sm font-extrabold text-slate-950 transition-colors hover:bg-emerald-300 disabled:opacity-40"
            >
              Vào phòng
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-3.5">
          <button
            type="button"
            onClick={() => setShowServerBox((prev) => !prev)}
            className="flex min-h-[48px] w-full items-center justify-between text-left text-xs font-bold text-slate-300"
          >
            <span>Máy chủ đám mây: Đã kết nối tự động (nâng cao)</span>
            <span>{showServerBox ? '▲' : '▼'}</span>
          </button>
          {showServerBox && (
            <div className="mt-2 space-y-2">
              <input
                type="url"
                value={serverUrl}
                onChange={(e) => {
                  setServerUrl(e.target.value);
                  saveCustomServerOrigin(e.target.value);
                }}
                placeholder={`Mặc định: ${DEFAULT_CLOUD_SERVER_ORIGIN}`}
                className="min-h-[48px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-base text-slate-100 placeholder:text-sm placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
              />
              <p className="text-[11px] leading-relaxed text-slate-400">
                Để trống để tự động kết nối máy chủ đám mây 24/7 (
                {DEFAULT_CLOUD_SERVER_ORIGIN}). Chỉ cần điền khi muốn đổi sang
                máy chủ riêng khác.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const isHost = snap.myPlayerId === snap.hostId;
  const me = snap.players.find((p) => p.id === snap.myPlayerId) ?? null;
  const aliveCount = snap.players.filter((p) => p.alive).length;
  const currentSpeaker =
    snap.players.find((p) => p.id === snap.currentSpeakerId) ?? null;
  const isMySpeakingTurn =
    snap.phase === 'DISCUSSING' && snap.currentSpeakerId === snap.myPlayerId;
  const currentCycleNumber =
    aliveCount > 0 && snap.turnCursor >= aliveCount ? 2 : 1;

  return (
    <div className="space-y-4 pb-6" data-testid="online-active-room">
      {/* Thanh đỉnh của phòng Online */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/80 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              client.status === 'connected'
                ? 'bg-emerald-400'
                : 'animate-pulse bg-amber-400'
            }`}
          />
          <span className="text-xs font-bold text-slate-200">
            {client.status === 'connected'
              ? isHost
                ? 'Chủ phòng Online'
                : 'Thành viên Online'
              : 'Đang kết nối lại...'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isHost && snap.phase !== 'LOBBY' && (
            <button
              type="button"
              onClick={() =>
                onlineRoomController.send({ type: 'BACK_TO_LOBBY' })
              }
              className="min-h-[48px] rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 text-xs font-bold text-amber-200"
            >
              Về sảnh
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmLeave(true)}
            className="min-h-[48px] rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-extrabold text-rose-200"
          >
            Rời phòng
          </button>
        </div>
      </div>

      {/* Thanh Mic đàm thoại WebRTC & Mã ID phòng */}
      <VoiceRoomBar
        snapshot={snap}
        voiceJoined={client.voiceJoined}
        localMicEffective={client.localMicEffective}
        localSpeaking={client.localSpeaking}
        speakerMuted={client.speakerMuted}
        micPermissionError={client.micPermissionError}
        peerVoice={client.peerVoice}
        onJoinVoice={() => void onlineRoomController.joinVoiceChat()}
        onToggleMic={() => onlineRoomController.toggleLocalMic()}
        onToggleSpeaker={() => onlineRoomController.toggleSpeakerMute()}
      />

      {client.error && (
        <div className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-3.5 py-2.5 text-xs font-semibold text-rose-200">
          {client.error}
        </div>
      )}

      {/* Màn công bố vai trò người vừa bị bình chọn loại (nhạc cao trào kịch tính!) */}
      {snap.recentElimination ? (
        <div className="space-y-3">
          {snap.lastVoteBreakdown && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5">
              <p className="mb-2 text-xs font-bold text-slate-300">
                Tổng kết phiếu bầu:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(snap.lastVoteBreakdown)
                  .filter(([, count]) => count > 0)
                  .sort((a, b) => b[1] - a[1])
                  .map(([candId, count]) => {
                    const pName =
                      snap.players.find((p) => p.id === candId)?.name ?? candId;
                    return (
                      <span
                        key={candId}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-100"
                      >
                        {pName}: {count} phiếu
                      </span>
                    );
                  })}
                {snap.lastBlankVoteCount > 0 && (
                  <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-semibold text-slate-300">
                    Phiếu trắng: {snap.lastBlankVoteCount}
                  </span>
                )}
              </div>
            </div>
          )}

          {isHost ? (
            <EliminationRevealModal
              reveal={snap.recentElimination}
              nextPhase={
                (snap.phase === 'LOBBY' ? 'SETUP' : snap.phase) as Phase
              }
              nextRoundNumber={snap.roundNumber}
              onContinue={() =>
                onlineRoomController.send({ type: 'ACKNOWLEDGE_ELIMINATION' })
              }
            />
          ) : (
            <div className="space-y-3">
              <EliminationRevealModal
                reveal={snap.recentElimination}
                nextPhase={
                  (snap.phase === 'LOBBY' ? 'SETUP' : snap.phase) as Phase
                }
                nextRoundNumber={snap.roundNumber}
                onContinue={() => {}}
              />
              <p className="text-center text-xs font-semibold text-amber-200">
                Đang chờ Chủ phòng bấm Tiếp tục cho cả phòng...
              </p>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* ==================== PHA 1: SẢNH CHỜ LOBBY ==================== */}
          {snap.phase === 'LOBBY' && (
            <OnlineLobbyView snapshot={snap} isHost={isHost} />
          )}

          {/* ==================== PHA 2: XEM TỪ BÍ MẬT TRÊN MÁY RIÊNG ==================== */}
          {snap.phase === 'DISTRIBUTING' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 text-center">
                <span className="text-xs font-bold tracking-wider text-amber-300 uppercase">
                  Nhận từ khóa trên máy riêng
                </span>
                <h2 className="mt-1 text-xl font-extrabold text-slate-50">
                  Đã sẵn sàng:{' '}
                  {snap.players.filter((p) => p.hasReadyWord).length} /{' '}
                  {snap.players.length} người
                </h2>
              </div>

              {client.secret && (
                <HoldToRevealCard
                  key={`${snap.roundNumber}-${snap.myPlayerId}`}
                  role={client.secret.isWhite ? 'white' : 'civilian'}
                  word={client.secret.word}
                  onRevealed={() => {
                    soundEngine.playSfx('reveal_card');
                    setLocalSawWord(true);
                  }}
                />
              )}

              {me?.hasReadyWord ? (
                <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-center text-sm font-bold text-emerald-200">
                  ✓ Bạn đã xác nhận nhớ từ! Đang đợi các thành viên còn lại...
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!localSawWord}
                  onClick={() => {
                    soundEngine.playSfx('tap');
                    onlineRoomController.send({ type: 'MARK_WORD_READY' });
                  }}
                  className="min-h-[56px] w-full rounded-2xl bg-emerald-400 px-5 text-base font-extrabold text-slate-950 shadow-lg transition-colors hover:bg-emerald-300 disabled:opacity-40"
                >
                  Tôi đã nhớ từ — Sẵn sàng vào lượt nói
                </button>
              )}

              {isHost && (
                <button
                  type="button"
                  onClick={() =>
                    onlineRoomController.send({ type: 'FORCE_END_DISTRIBUTE' })
                  }
                  className="min-h-[48px] w-full rounded-xl border border-slate-700 bg-slate-900 px-4 text-xs font-bold text-slate-300"
                >
                  Chủ phòng: Bắt đầu lượt nói ngay
                </button>
              )}
            </div>
          )}

          {/* ==================== PHA 3: CHƠI THEO LƯỢT 40S × 2 LƯỢT/NGƯỜI ==================== */}
          {snap.phase === 'DISCUSSING' && (
            <div className="space-y-4">
              {snap.roundNotice && (
                <div className="rounded-2xl border border-amber-400/50 bg-amber-500/15 p-3.5 text-center text-xs font-bold text-amber-200">
                  {snap.roundNotice}
                </div>
              )}

              <div className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
                <div>
                  <span className="text-xs font-bold text-amber-300 uppercase">
                    Vòng {snap.roundNumber} • Hiệp {currentCycleNumber} / 2
                  </span>
                  <h2 className="text-xl font-extrabold text-slate-50">
                    Lượt nói {snap.turnCursor + 1} / {snap.turnQueueIds.length}
                  </h2>
                </div>
                <span className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200">
                  Còn sống: {aliveCount}/{snap.players.length}
                </span>
              </div>

              {/* Thẻ người đang được mở Mic nói */}
              {currentSpeaker && (
                <div
                  className={`space-y-1.5 rounded-2xl border-2 p-4 text-center ${
                    isMySpeakingTurn
                      ? 'border-emerald-400 bg-emerald-500/15'
                      : 'border-amber-400/60 bg-amber-500/10'
                  }`}
                >
                  <p className="text-xs font-extrabold tracking-wider text-amber-200 uppercase">
                    {isMySpeakingTurn
                      ? '🎙️ ĐANG TỚI LƯỢT CỦA BẠN — MIC ĐANG MỞ!'
                      : '🎙️ Người đang được mở Mic phát biểu'}
                  </p>
                  <p className="break-words text-[30px] leading-tight font-extrabold text-slate-50">
                    {currentSpeaker.name}
                  </p>
                  <p className="text-xs text-slate-200">
                    {isMySpeakingTurn
                      ? 'Hãy mô tả ngắn gọn từ của bạn trong 40 giây. Các Mic khác đã bị khóa!'
                      : `Chỉ ${currentSpeaker.name} được mở Mic lúc này. Sau khi mỗi người xong đủ 2 lượt sẽ vào Phòng Bình Chọn.`}
                  </p>
                </div>
              )}

              {/* Đồng hồ 40 giây tự động (có âm đếm ngược 10 giây cuối!) */}
              <CountdownClock
                totalSeconds={TURN_DURATION_SECONDS}
                deadlineMs={snap.phaseDeadlineMs}
                serverNowMs={snap.serverNowMs}
                resetKey={`online-turn-${snap.roundNumber}-${snap.turnCursor}`}
                label="Thời gian lượt nói (40 giây)"
                onExpire={() =>
                  onlineRoomController.send({ type: 'CHECK_DEADLINE' })
                }
              />

              {isMySpeakingTurn && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playSfx('tap');
                    onlineRoomController.send({ type: 'END_SPEAKER_TURN' });
                  }}
                  className="min-h-[56px] w-full rounded-2xl bg-emerald-400 px-5 text-base font-extrabold text-slate-950 shadow-lg transition-colors hover:bg-emerald-300"
                >
                  Xong lượt nói → Chuyển người tiếp theo
                </button>
              )}

              {/* Danh sách thứ tự thành viên */}
              <ul className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5">
                {snap.players.map((p, idx) => {
                  const isActiveTurn = p.alive && p.id === snap.currentSpeakerId;
                  return (
                    <li
                      key={p.id}
                      className={`flex min-h-[52px] items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                        !p.alive
                          ? 'border-slate-800/80 bg-slate-950/50 opacity-60'
                          : isActiveTurn
                            ? 'border-emerald-400 bg-emerald-500/15'
                            : 'border-slate-800 bg-slate-900'
                      }`}
                    >
                      <span
                        className={`truncate text-sm font-bold ${
                          !p.alive
                            ? 'text-slate-400 line-through'
                            : 'text-slate-100'
                        }`}
                      >
                        {idx + 1}. {p.name}
                        {p.id === snap.myPlayerId ? ' (Bạn)' : ''}
                      </span>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isActiveTurn ? (
                          <span className="rounded-full border border-emerald-400/60 bg-emerald-500/20 px-2.5 py-0.5 text-xs font-extrabold text-emerald-200">
                            🎙️ Đang tới lượt
                          </span>
                        ) : p.alive ? (
                          <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-slate-400">
                            🔇 Khóa chờ lượt
                          </span>
                        ) : (
                          <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold text-rose-200">
                            🔒 Đã loại
                            {p.revealedRole
                              ? ` • ${ROLE_BADGES[p.revealedRole].label}`
                              : ''}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* ==================== PHA 4: PHÒNG BÌNH CHỌN 3 PHÚT (MỞ TOÀN BỘ MIC) ==================== */}
          {snap.phase === 'VOTING' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 text-center text-xs font-extrabold text-emerald-200">
                🎙️ Phòng Bình Chọn — Tất cả Mic của người chơi còn sống đã được
                bật để tranh luận!
              </div>

              <header className="space-y-1.5 rounded-2xl border border-rose-500/40 bg-slate-900/90 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold tracking-wider text-rose-300 uppercase">
                    {snap.voteAttempt === 2
                      ? '⚡ Vòng bầu phụ hòa phiếu'
                      : `Bình chọn vòng ${snap.roundNumber}`}
                  </span>
                  <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-200">
                    Đã bầu:{' '}
                    {snap.players.filter((p) => p.alive && p.hasVoted).length}/
                    {aliveCount}
                  </span>
                </div>
                <h2 className="text-xl font-extrabold text-slate-50">
                  {snap.voteAttempt === 2
                    ? 'Chọn 1 người trong nhóm đồng phiếu cao nhất'
                    : 'Bình chọn loại 1 người đáng ngờ nhất'}
                </h2>
                <p className="text-xs text-slate-300">
                  Khi tất cả gửi xong sẽ chốt kết quả ngay. Sau 3 phút ai chưa
                  bầu sẽ tự tính là <strong>Phiếu trắng</strong>.
                </p>
                {snap.roundNotice && (
                  <p className="text-xs font-semibold text-amber-200">
                    {snap.roundNotice}
                  </p>
                )}
              </header>

              {/* Đồng hồ 3 phút (180 giây) + âm đếm ngược 10 giây cuối */}
              <CountdownClock
                totalSeconds={VOTE_DURATION_SECONDS}
                deadlineMs={snap.phaseDeadlineMs}
                serverNowMs={snap.serverNowMs}
                resetKey={`online-vote-${snap.roundNumber}-${snap.voteAttempt}`}
                label="Thời gian bình chọn (3 phút)"
                onExpire={() =>
                  onlineRoomController.send({ type: 'CHECK_DEADLINE' })
                }
              />

              {me?.alive ? (
                <div className="space-y-2.5">
                  {snap.players
                    .filter((p) => snap.eligibleCandidateIds.includes(p.id))
                    .map((candidate) => {
                      const isChosen =
                        (selectedVoteId ?? submittedVoteId) === candidate.id;
                      const isLockedVote = submittedVoteId === candidate.id;
                      return (
                        <button
                          key={candidate.id}
                          type="button"
                          onClick={() => setSelectedVoteId(candidate.id)}
                          className={`flex min-h-[56px] w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-all ${
                            isChosen
                              ? 'border-rose-400 bg-rose-500/20 text-slate-50'
                              : 'border-slate-800 bg-slate-900/85 text-slate-100'
                          }`}
                        >
                          <span className="truncate pr-2 text-base font-bold">
                            {candidate.name}
                            {candidate.id === snap.myPlayerId ? ' (Bạn)' : ''}
                          </span>
                          <span className="shrink-0 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 text-xs font-bold text-rose-200">
                            {isLockedVote
                              ? '✓ Đã bầu'
                              : isChosen
                                ? 'Đang chọn'
                                : 'Chọn'}
                          </span>
                        </button>
                      );
                    })}

                  {/* Lựa chọn Phiếu trắng chủ động */}
                  <button
                    type="button"
                    onClick={() => setSelectedVoteId(BLANK_VOTE_TARGET)}
                    className={`flex min-h-[50px] w-full items-center justify-between rounded-xl border px-4 py-2.5 text-left ${
                      (selectedVoteId ?? submittedVoteId) === BLANK_VOTE_TARGET
                        ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                        : 'border-slate-800 bg-slate-900/60 text-slate-300'
                    }`}
                  >
                    <span className="text-sm font-bold">
                      🏳️ Bỏ phiếu trắng (Không bầu ai)
                    </span>
                    <span className="text-xs font-bold">
                      {submittedVoteId === BLANK_VOTE_TARGET
                        ? '✓ Đã gửi'
                        : selectedVoteId === BLANK_VOTE_TARGET
                          ? 'Đang chọn'
                          : 'Chọn'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!selectedVoteId}
                    onClick={() => {
                      if (!selectedVoteId) return;
                      soundEngine.playSfx('vote_cast');
                      setSubmittedVoteId(selectedVoteId);
                      onlineRoomController.send({
                        type: 'CAST_VOTE',
                        targetId: selectedVoteId,
                      });
                    }}
                    className="min-h-[56px] w-full rounded-2xl bg-rose-500 px-5 text-base font-extrabold text-white shadow-lg transition-colors hover:bg-rose-400 disabled:opacity-40"
                  >
                    {me.hasVoted
                      ? 'Cập nhật lựa chọn của bạn'
                      : 'Xác nhận gửi phiếu'}
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl border border-rose-500/30 bg-rose-950/30 p-5 text-center text-sm font-semibold text-rose-200">
                  🔒 Bạn đã bị loại nên không tham gia bỏ phiếu và Mic bị ngắt
                  cho tới khi màn chơi kết thúc.
                </div>
              )}
            </div>
          )}

          {/* ==================== PHA 5: KẾT QUẢ & MỞ LẠI TOÀN BỘ MIC ==================== */}
          {snap.phase === 'RESULT' && snap.winner && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-center text-xs font-bold text-emerald-200">
                🎙️ Màn chơi kết thúc — Toàn bộ Mic đã được mở lại cho cả phòng!
              </div>

              <section className="space-y-2 rounded-3xl border border-amber-400/50 bg-slate-900/95 p-6 text-center">
                <h2 className="text-2xl font-extrabold text-amber-300">
                  {snap.winner === 'civilian'
                    ? 'PHE DÂN THƯỜNG THẮNG!'
                    : snap.winner === 'wolf'
                      ? 'PHE SÓI CHIẾN THẮNG!'
                      : 'MŨ TRẮNG CHIẾN THẮNG!'}
                </h2>
                {snap.winReason && (
                  <p className="text-sm text-slate-100">{snap.winReason}</p>
                )}
              </section>

              {snap.revealedPair && (
                <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-200">
                      Giải mã cặp từ khóa
                    </span>
                    <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200">
                      {snap.revealedPair.category} •{' '}
                      {DIFFICULTY_LABELS[snap.revealedPair.difficulty]}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                      <p className="text-xs font-bold text-emerald-200">
                        Từ Dân thường
                      </p>
                      <p className="mt-1 text-lg font-extrabold text-emerald-300">
                        {snap.revealedPair.wordA}
                      </p>
                    </div>
                    <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
                      <p className="text-xs font-bold text-rose-200">Từ Sói</p>
                      <p className="mt-1 text-lg font-extrabold text-rose-300">
                        {snap.revealedPair.wordB}
                      </p>
                    </div>
                  </div>
                  {snap.revealedPair.hintWhyClose && (
                    <p className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs leading-relaxed text-slate-200">
                      {snap.revealedPair.hintWhyClose}
                    </p>
                  )}
                </section>
              )}

              <section className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
                <h3 className="text-sm font-bold text-slate-200">
                  Bảng vai trò cả phòng
                </h3>
                <ul className="space-y-2">
                  {snap.players.map((p, idx) => (
                    <li
                      key={p.id}
                      className="flex min-h-[52px] items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-100">
                          {idx + 1}. {p.name}
                        </p>
                        <p className="truncate text-xs text-slate-300">
                          {p.revealedWord
                            ? `Từ: "${p.revealedWord}"`
                            : 'Không có từ khóa'}
                        </p>
                      </div>
                      {p.revealedRole && (
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold ${ROLE_BADGES[p.revealedRole].cls}`}
                        >
                          {ROLE_BADGES[p.revealedRole].label}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>

              {isHost ? (
                <button
                  type="button"
                  onClick={() =>
                    onlineRoomController.send({ type: 'BACK_TO_LOBBY' })
                  }
                  className="min-h-[56px] w-full rounded-2xl bg-amber-400 px-6 text-base font-extrabold text-slate-950"
                >
                  Đưa cả phòng về Sảnh chơi ván mới
                </button>
              ) : (
                <p className="text-center text-xs font-semibold text-amber-200">
                  Đang chờ Chủ phòng mở ván tiếp theo...
                </p>
              )}
            </div>
          )}
        </>
      )}

      {confirmLeave && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-4 backdrop-blur-xs sm:items-center"
        >
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <h2 className="text-center text-lg font-extrabold text-slate-50">
              Rời khỏi phòng {snap.roomId}?
            </h2>
            <p className="text-center text-xs text-slate-300">
              Kết nối Mic và phòng chơi sẽ ngắt. Bạn có thể nhập lại mã phòng để
              kết nối lại ghế của mình.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmLeave(false)}
                className="min-h-[50px] rounded-xl border border-slate-700 bg-slate-800 px-4 text-sm font-bold text-slate-200"
              >
                Ở lại
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLeave(false);
                  onlineRoomController.leaveRoom();
                }}
                className="min-h-[50px] rounded-xl bg-rose-500 px-4 text-sm font-extrabold text-white"
              >
                Rời phòng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function OnlineLobbyView({
  snapshot,
  isHost,
}: {
  snapshot: NonNullable<OnlineClientState['snapshot']>;
  isHost: boolean;
}) {
  const playerCount = snapshot.players.length;
  const { config } = snapshot;
  const validation = validateRoleConfig(
    {
      civilianCount: config.civilianCount,
      wolfCount: config.wolfCount,
      whiteCount: config.whiteCount,
    },
    playerCount,
  );

  const themeChoices = [...GAME_THEMES, RANDOM_THEME_OPTION];
  const diffs: { value: Difficulty; label: string }[] = [
    { value: 'de', label: 'Dễ' },
    { value: 'trung_binh', label: 'Trung bình' },
    { value: 'kho', label: 'Khó' },
  ];

  const adjustWolf = (delta: number) => {
    const nextWolf = config.wolfCount + delta;
    const nextCiv = playerCount - nextWolf - config.whiteCount;
    if (nextWolf < 1 || nextCiv < 1) return;
    onlineRoomController.send({
      type: 'UPDATE_LOBBY_CONFIG',
      patch: {
        customRoleMode: true,
        wolfCount: nextWolf,
        civilianCount: nextCiv,
      },
    });
  };

  const adjustWhite = (delta: number) => {
    const nextWhite = config.whiteCount + delta;
    const nextCiv = playerCount - config.wolfCount - nextWhite;
    if (nextWhite < 0 || nextCiv < 1) return;
    onlineRoomController.send({
      type: 'UPDATE_LOBBY_CONFIG',
      patch: {
        customRoleMode: true,
        whiteCount: nextWhite,
        civilianCount: nextCiv,
      },
    });
  };

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-100">
            Thành viên trong phòng ({playerCount}/{MAX_PLAYERS})
          </h2>
          <span className="text-xs font-semibold text-amber-300">
            Cần {MIN_PLAYERS}–{MAX_PLAYERS} người
          </span>
        </div>

        <ul className="space-y-2">
          {snapshot.players.map((p, idx) => (
            <li
              key={p.id}
              className="flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/85 px-3 py-1.5"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-xs font-bold text-amber-300">
                  {idx + 1}.
                </span>
                <span className="truncate text-sm font-bold text-slate-100">
                  {p.name}
                  {p.id === snapshot.myPlayerId ? ' (Bạn)' : ''}
                </span>
                {p.id === snapshot.hostId && (
                  <span className="rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-extrabold text-amber-200">
                    Chủ phòng
                  </span>
                )}
              </div>

              {isHost && p.id !== snapshot.myPlayerId && (
                <button
                  type="button"
                  aria-label={`Mời ${p.name} ra khỏi phòng`}
                  onClick={() =>
                    onlineRoomController.send({
                      type: 'KICK_PLAYER',
                      playerId: p.id,
                    })
                  }
                  className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-lg text-xs font-bold text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-100">
            Cấu hình ván chơi
          </h2>
          {isHost && (
            <button
              type="button"
              onClick={() =>
                onlineRoomController.send({
                  type: 'UPDATE_LOBBY_CONFIG',
                  patch: { customRoleMode: !config.customRoleMode },
                })
              }
              className="min-h-[48px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-bold text-slate-200"
            >
              {config.customRoleMode ? 'Về tự động' : 'Tùy chỉnh phe'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5">
            <p className="text-xs font-semibold text-emerald-200">Dân thường</p>
            <p className="text-xl font-extrabold text-emerald-300">
              {config.civilianCount}
            </p>
          </div>
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5">
            <p className="text-xs font-semibold text-rose-200">Sói</p>
            <p className="text-xl font-extrabold text-rose-300">
              {config.wolfCount}
            </p>
          </div>
          <div className="rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/10 p-2.5">
            <p className="text-xs font-semibold text-fuchsia-200">Mũ trắng</p>
            <p className="text-xl font-extrabold text-fuchsia-300">
              {config.whiteCount}
            </p>
          </div>
        </div>

        {isHost && config.customRoleMode && (
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-200">
                Số Sói
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => adjustWolf(-1)}
                  className="min-h-[48px] min-w-[48px] rounded-xl border border-slate-700 bg-slate-800 font-bold"
                >
                  −
                </button>
                <span className="w-6 text-center font-bold">
                  {config.wolfCount}
                </span>
                <button
                  type="button"
                  onClick={() => adjustWolf(1)}
                  className="min-h-[48px] min-w-[48px] rounded-xl border border-slate-700 bg-slate-800 font-bold"
                >
                  +
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-fuchsia-200">
                Số Mũ trắng
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => adjustWhite(-1)}
                  className="min-h-[48px] min-w-[48px] rounded-xl border border-slate-700 bg-slate-800 font-bold"
                >
                  −
                </button>
                <span className="w-6 text-center font-bold">
                  {config.whiteCount}
                </span>
                <button
                  type="button"
                  onClick={() => adjustWhite(1)}
                  className="min-h-[48px] min-w-[48px] rounded-xl border border-slate-700 bg-slate-800 font-bold"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        )}

        {isHost ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              {themeChoices.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() =>
                    onlineRoomController.send({
                      type: 'UPDATE_LOBBY_CONFIG',
                      patch: { theme: t },
                    })
                  }
                  className={`min-h-[48px] rounded-xl border px-3 text-left text-xs font-bold ${
                    config.theme === t
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-950/70 text-slate-200'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {diffs.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() =>
                    onlineRoomController.send({
                      type: 'UPDATE_LOBBY_CONFIG',
                      patch: { difficulty: d.value },
                    })
                  }
                  className={`min-h-[48px] rounded-xl border text-xs font-extrabold ${
                    config.difficulty === d.value
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-950/70 text-slate-200'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-300">
            Chủ đề: <strong className="text-slate-100">{config.theme}</strong> •
            Độ khó:{' '}
            <strong className="text-slate-100">
              {DIFFICULTY_LABELS[config.difficulty]}
            </strong>
          </p>
        )}

        {!validation.valid && (
          <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200">
            {validation.error}
          </p>
        )}
      </section>

      {isHost ? (
        <button
          type="button"
          disabled={!validation.valid}
          onClick={() => {
            soundEngine.playSfx('tap');
            onlineRoomController.send({ type: 'START_ONLINE_GAME' });
          }}
          className="min-h-[56px] w-full rounded-2xl bg-amber-400 px-6 text-base font-extrabold text-slate-950 shadow-lg transition-colors hover:bg-amber-300 disabled:opacity-40"
        >
          Bắt đầu ván Online ({playerCount} người)
        </button>
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 text-center text-sm font-semibold text-slate-200">
          Hãy bấm <strong>🎙️ Kết nối Mic</strong> phía trên trong lúc chờ Chủ
          phòng bắt đầu ván!
        </div>
      )}
    </div>
  );
}
