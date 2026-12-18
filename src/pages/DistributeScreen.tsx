import { useEffect, useState } from 'react';
import { HoldToRevealCard } from '../components/HoldToRevealCard';
import type { Player } from '../core/types';

export interface DistributeScreenProps {
  players: readonly Player[];
  distributeIndex: number;
  onMarkWordSeen: () => void;
  onNextDistribute: () => void;
}

export function DistributeScreen({
  players,
  distributeIndex,
  onMarkWordSeen,
  onNextDistribute,
}: DistributeScreenProps) {
  // Tách biệt hoàn toàn 2 màn hình con:
  // 'WAIT_PASS' tuyệt đối KHÔNG gắn bất kỳ dữ liệu từ khóa/vai trò nào lên DOM.
  const [subScreen, setSubScreen] = useState<'WAIT_PASS' | 'SECRET_VIEW'>(
    'WAIT_PASS',
  );

  useEffect(() => {
    setSubScreen('WAIT_PASS');
  }, [distributeIndex]);

  const currentPlayer = players[distributeIndex];
  if (!currentPlayer) return null;

  const isLastPlayer = distributeIndex + 1 >= players.length;

  if (subScreen === 'WAIT_PASS') {
    return (
      <div
        className="flex min-h-[calc(100dvh-6.5rem)] flex-col justify-between space-y-6 py-2"
        data-testid="distribute-pass-screen"
      >
        <div className="space-y-2 text-center">
          <span className="inline-block rounded-full border border-slate-700 bg-slate-900 px-3.5 py-1 text-xs font-bold text-slate-200">
            Lượt nhận từ {distributeIndex + 1} / {players.length}
          </span>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-amber-400 transition-all duration-300"
              style={{
                width: `${((distributeIndex + 1) / players.length) * 100}%`,
              }}
            />
          </div>
        </div>

        <div className="space-y-5 rounded-3xl border border-slate-800 bg-slate-900/90 p-6 text-center shadow-xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-8 w-8"
              aria-hidden="true"
            >
              <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
              <path d="M12 18h.01" />
            </svg>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold tracking-wider text-slate-300 uppercase">
              Hãy trao điện thoại cho
            </p>
            <h1
              data-testid="pass-player-name"
              className="break-words text-[32px] leading-tight font-extrabold text-amber-300"
            >
              {currentPlayer.name}
            </h1>
          </div>

          <p className="mx-auto max-w-xs rounded-xl border border-slate-800 bg-slate-950/80 px-3.5 py-2.5 text-xs leading-relaxed text-slate-300">
            Những người khác vui lòng quay mặt đi. Chỉ{' '}
            <strong className="text-slate-100">{currentPlayer.name}</strong>{' '}
            được bấm nút bên dưới!
          </p>
        </div>

        <button
          type="button"
          data-testid="confirm-identity-button"
          onClick={() => setSubScreen('SECRET_VIEW')}
          className="min-h-[56px] w-full rounded-2xl bg-amber-400 px-5 text-base font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:bg-amber-300 active:scale-[0.99]"
        >
          Tôi là {currentPlayer.name} — Xem từ bí mật
        </button>
      </div>
    );
  }

  return (
    <div
      className="flex min-h-[calc(100dvh-6.5rem)] flex-col justify-between space-y-5 py-2"
      data-testid="distribute-reveal-screen"
    >
      <div className="space-y-1 text-center">
        <span className="inline-block rounded-full border border-slate-700 bg-slate-900 px-3.5 py-1 text-xs font-bold text-slate-200">
          Người chơi {distributeIndex + 1} / {players.length}
        </span>
        <h1 className="break-words text-[30px] leading-tight font-extrabold text-slate-50">
          {currentPlayer.name}
        </h1>
      </div>

      <HoldToRevealCard
        key={currentPlayer.id}
        role={currentPlayer.role}
        word={currentPlayer.word}
        onRevealed={onMarkWordSeen}
      />

      <div className="space-y-2">
        {!currentPlayer.hasSeenWord && (
          <p className="text-center text-xs font-medium text-amber-200">
            Hãy mở xem từ ít nhất 1 lần trước khi chuyền máy tiếp.
          </p>
        )}
        <button
          type="button"
          data-testid="next-distribute-button"
          disabled={!currentPlayer.hasSeenWord}
          onClick={() => {
            setSubScreen('WAIT_PASS');
            onNextDistribute();
          }}
          className="min-h-[56px] w-full rounded-2xl bg-emerald-400 px-5 text-base font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition-all hover:bg-emerald-300 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isLastPlayer
            ? 'Đã nhớ từ — Bắt đầu thảo luận'
            : 'Đã nhớ từ — Ẩn và chuyền máy'}
        </button>
      </div>
    </div>
  );
}
