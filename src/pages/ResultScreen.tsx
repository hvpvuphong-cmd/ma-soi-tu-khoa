import { useEffect, useRef } from 'react';
import { PlayerList } from '../components/PlayerList';
import type { Difficulty, Player, Role, WordPair } from '../core/types';

export interface ResultScreenProps {
  winner: Role;
  winReason: string | null;
  pair: WordPair | null;
  players: readonly Player[];
  onRecordUsedAndPrefetch: () => void;
  onPlayAgainSameNames: () => void;
}

const WINNER_STYLES: Record<
  Role,
  { badge: string; title: string; boxClass: string; textClass: string }
> = {
  civilian: {
    badge: 'Chiến thắng chính nghĩa',
    title: 'PHE DÂN THƯỜNG THẮNG!',
    boxClass: 'border-emerald-400/50 bg-emerald-500/15',
    textClass: 'text-emerald-300',
  },
  wolf: {
    badge: 'Ẩn mình xuất sắc',
    title: 'PHE SÓI CHIẾN THẮNG!',
    boxClass: 'border-rose-400/50 bg-rose-500/15',
    textClass: 'text-rose-300',
  },
  white: {
    badge: 'Đỉnh cao suy luận',
    title: 'MŨ TRẮNG LẬT KÈO THẮNG!',
    boxClass: 'border-fuchsia-400/50 bg-fuchsia-500/15',
    textClass: 'text-fuchsia-300',
  },
};

const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  de: 'Dễ',
  trung_binh: 'Trung bình',
  kho: 'Khó',
};

export function ResultScreen({
  winner,
  winReason,
  pair,
  players,
  onRecordUsedAndPrefetch,
  onPlayAgainSameNames,
}: ResultScreenProps) {
  const didRecordRef = useRef(false);

  useEffect(() => {
    if (didRecordRef.current) return;
    didRecordRef.current = true;
    onRecordUsedAndPrefetch();
  }, [onRecordUsedAndPrefetch]);

  const meta = WINNER_STYLES[winner];

  return (
    <div className="space-y-4 pb-6" data-testid="result-screen">
      {/* Huy hiệu phe thắng */}
      <section
        className={`space-y-2 rounded-3xl border p-6 text-center shadow-xl ${meta.boxClass}`}
      >
        <span className="inline-block rounded-full border border-slate-700/80 bg-slate-900/80 px-3.5 py-1 text-xs font-bold tracking-wider text-slate-200 uppercase">
          {meta.badge}
        </span>
        <h1
          data-testid="winner-headline"
          className={`text-2xl font-extrabold tracking-tight ${meta.textClass}`}
        >
          {meta.title}
        </h1>
        {winReason && (
          <p className="text-sm leading-relaxed text-slate-100">{winReason}</p>
        )}
      </section>

      {/* Lộ cặp từ khóa A / B & hintWhyClose */}
      {pair && (
        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-200">
              Giải mã cặp từ khóa
            </h2>
            <span className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200">
              {pair.category} • {DIFFICULTY_LABELS[pair.difficulty]}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
              <p className="text-xs font-bold text-emerald-200">
                Từ Dân thường (A)
              </p>
              <p
                data-testid="result-word-a"
                className="mt-1 break-words text-lg font-extrabold text-emerald-300"
              >
                {pair.wordA}
              </p>
            </div>
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
              <p className="text-xs font-bold text-rose-200">Từ Sói (B)</p>
              <p
                data-testid="result-word-b"
                className="mt-1 break-words text-lg font-extrabold text-rose-300"
              >
                {pair.wordB}
              </p>
            </div>
          </div>

          {pair.hintWhyClose && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
              <p className="text-xs font-bold text-amber-300">
                Vì sao dễ nhầm mà vẫn khác nhau?
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-200">
                {pair.hintWhyClose}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Bảng vai trò toàn nhóm */}
      <section className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
        <h2 className="text-sm font-bold text-slate-200">
          Bảng vai trò toàn nhóm
        </h2>
        <PlayerList players={players} revealRoles={true} />
      </section>

      <button
        type="button"
        data-testid="play-again-button"
        onClick={onPlayAgainSameNames}
        className="min-h-[56px] w-full rounded-2xl bg-amber-400 px-6 text-base font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:bg-amber-300 active:scale-[0.99]"
      >
        Chơi ván mới giữ nguyên tên
      </button>
    </div>
  );
}
