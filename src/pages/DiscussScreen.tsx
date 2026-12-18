import { PlayerList } from '../components/PlayerList';
import { TurnTimer } from '../components/TurnTimer';
import type { Player } from '../core/types';

export interface DiscussScreenProps {
  players: readonly Player[];
  roundNumber: number;
  firstSpeakerId: string | null;
  onStartVoting: () => void;
}

export function DiscussScreen({
  players,
  roundNumber,
  firstSpeakerId,
  onStartVoting,
}: DiscussScreenProps) {
  const aliveCount = players.filter((p) => p.alive).length;
  const firstSpeaker = players.find((p) => p.id === firstSpeakerId) ?? null;

  return (
    <div className="space-y-4 pb-6" data-testid="discuss-screen">
      <header className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <div>
          <span className="text-xs font-bold tracking-wider text-amber-300 uppercase">
            Pha mô tả & suy luận
          </span>
          <h1 className="text-2xl font-extrabold text-slate-50">
            Vòng thảo luận {roundNumber}
          </h1>
        </div>
        <span className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200">
          Còn sống: {aliveCount}/{players.length}
        </span>
      </header>

      {/* Thẻ người mở lời */}
      {firstSpeaker && (
        <section className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-4 text-center">
          <p className="text-xs font-bold tracking-wider text-amber-200 uppercase">
            Người mở lời vòng này
          </p>
          <p
            data-testid="first-speaker-name"
            className="mt-1 break-words text-[30px] leading-tight font-extrabold text-amber-300"
          >
            {firstSpeaker.name}
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
            Mỗi người nói ngắn gọn 1 câu mô tả theo chiều kim đồng hồ. Tuyệt đối
            không nói trực tiếp từ khóa!
          </p>
        </section>
      )}

      {/* Đồng hồ tùy chọn 60 giây (mặc định tắt) */}
      <TurnTimer />

      {/* Danh sách người chơi (tuyệt đối không lộ vai trò hay từ khóa) */}
      <section className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
        <h2 className="text-sm font-bold text-slate-200">
          Thứ tự người chơi trên bàn
        </h2>
        <PlayerList
          players={players}
          firstSpeakerId={firstSpeakerId}
          revealRoles={false}
        />
      </section>

      <button
        type="button"
        data-testid="go-to-vote-button"
        onClick={onStartVoting}
        className="min-h-[56px] w-full rounded-2xl bg-amber-400 px-6 text-base font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:bg-amber-300 active:scale-[0.99]"
      >
        Bắt đầu loại người
      </button>
    </div>
  );
}
