import { useState } from 'react';
import type { Player } from '../core/types';
import { soundEngine } from '../services/soundService';

export interface VoteScreenProps {
  players: readonly Player[];
  roundNumber: number;
  onEliminatePlayer: (playerId: string) => void;
  onCancelVoting: () => void;
}

export function VoteScreen({
  players,
  roundNumber,
  onEliminatePlayer,
  onCancelVoting,
}: VoteScreenProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmingPlayer, setConfirmingPlayer] = useState<Player | null>(null);

  const alivePlayers = players.filter((p) => p.alive);

  return (
    <div className="space-y-4 pb-6" data-testid="vote-screen">
      <header className="space-y-1 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <span className="text-xs font-bold tracking-wider text-rose-300 uppercase">
          Biểu quyết vòng {roundNumber}
        </span>
        <h1 className="text-2xl font-extrabold text-slate-50">
          Chọn 1 người để loại
        </h1>
        <p className="text-xs leading-relaxed text-slate-300">
          Cả nhóm đếm 1–2–3 chỉ tay cùng lúc ngoài đời. Nếu{' '}
          <strong className="text-slate-100">hòa phiếu</strong>, những người đồng
          phiếu cao nhất tự biện hộ thêm 1 câu rồi nhóm biểu quyết lại để chốt 1
          người cuối cùng.
        </p>
      </header>

      <section className="space-y-2.5">
        {alivePlayers.map((player) => {
          const isSelected = selectedId === player.id;
          return (
            <button
              key={player.id}
              type="button"
              data-testid={`vote-candidate-${player.id}`}
              onClick={() => {
                soundEngine.playSfx('tap');
                setSelectedId(player.id);
                setConfirmingPlayer(player);
              }}
              className={`flex min-h-[56px] w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition-all ${
                isSelected
                  ? 'border-rose-400 bg-rose-500/20 text-slate-50'
                  : 'border-slate-800 bg-slate-900/85 text-slate-100 hover:border-slate-600'
              }`}
            >
              <span className="truncate pr-2 text-lg font-bold">
                {player.name}
              </span>
              <span className="shrink-0 rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-200">
                Chọn loại
              </span>
            </button>
          );
        })}
      </section>

      <button
        type="button"
        onClick={onCancelVoting}
        className="min-h-[48px] w-full rounded-xl border border-slate-700 bg-slate-900 px-4 text-sm font-bold text-slate-200 hover:border-slate-500"
      >
        Quay lại thảo luận
      </button>

      {confirmingPlayer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-vote-title"
          data-testid="vote-confirm-dialog"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-4 backdrop-blur-xs sm:items-center"
        >
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="space-y-1.5 text-center">
              <span className="inline-block rounded-full border border-rose-400/40 bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-200">
                Xác nhận biểu quyết
              </span>
              <h2
                id="confirm-vote-title"
                className="break-words text-xl font-extrabold text-slate-50"
              >
                Loại {confirmingPlayer.name} khỏi ván?
              </h2>
              <p className="text-xs text-slate-300">
                Hành động này sẽ chốt kết quả bỏ phiếu của vòng {roundNumber}.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="cancel-confirm-vote"
                onClick={() => setConfirmingPlayer(null)}
                className="min-h-[50px] rounded-xl border border-slate-700 bg-slate-800 px-4 text-sm font-bold text-slate-200"
              >
                Chọn lại
              </button>
              <button
                type="button"
                data-testid="confirm-eliminate-button"
                onClick={() => {
                  const id = confirmingPlayer.id;
                  setConfirmingPlayer(null);
                  onEliminatePlayer(id);
                }}
                className="min-h-[50px] rounded-xl bg-rose-500 px-4 text-sm font-extrabold text-white hover:bg-rose-400"
              >
                Xác nhận loại
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
