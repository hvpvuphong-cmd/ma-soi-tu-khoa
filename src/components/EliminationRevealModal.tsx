import type {
  EliminationReveal,
  Phase,
  Role,
  WhiteGuessTrigger,
} from '../core/types';

export interface EliminationRevealModalProps {
  reveal: EliminationReveal;
  nextPhase: Phase;
  nextRoundNumber: number;
  whiteGuessTrigger: WhiteGuessTrigger | null;
  onContinue: () => void;
}

const ROLE_REVEAL_CONFIG: Record<
  Role,
  {
    roleTitle: string;
    subtitle: string;
    cardClass: string;
    badgeClass: string;
    titleClass: string;
  }
> = {
  civilian: {
    roleTitle: 'DÂN THƯỜNG',
    subtitle: 'Nhóm vừa loại nhầm một Dân thường! Hãy cẩn thận hơn ở lượt sau.',
    cardClass: 'border-emerald-400/50 bg-emerald-500/10',
    badgeClass: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200',
    titleClass: 'text-emerald-300',
  },
  wolf: {
    roleTitle: 'MA SÓI',
    subtitle: 'Chính xác! Cả nhóm đã vạch mặt thành công một con Sói!',
    cardClass: 'border-rose-400/50 bg-rose-500/10',
    badgeClass: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
    titleClass: 'text-rose-300',
  },
  white: {
    roleTitle: 'MŨ TRẮNG',
    subtitle:
      'Bất ngờ chưa! Người vừa bị chỉ mặt là Mũ trắng — chuẩn bị đến màn đoán từ lật kèo!',
    cardClass: 'border-fuchsia-400/50 bg-fuchsia-500/10',
    badgeClass: 'border-fuchsia-400/50 bg-fuchsia-500/20 text-fuchsia-200',
    titleClass: 'text-fuchsia-300',
  },
};

export function EliminationRevealModal({
  reveal,
  nextPhase,
  nextRoundNumber,
  whiteGuessTrigger,
  onContinue,
}: EliminationRevealModalProps) {
  const meta = ROLE_REVEAL_CONFIG[reveal.role];

  let continueLabel = `Tiếp tục sang Vòng thảo luận ${nextRoundNumber}`;
  if (nextPhase === 'WHITE_GUESS') {
    continueLabel =
      whiteGuessTrigger === 'FINAL_TWO'
        ? 'Tiếp tục — Phán quyết 2 người cuối'
        : 'Tiếp tục — Mũ trắng đoán từ lật kèo';
  } else if (nextPhase === 'RESULT') {
    continueLabel = 'Xem kết quả chung cuộc';
  }

  return (
    <div
      className="flex min-h-[calc(100dvh-6.5rem)] flex-col justify-between space-y-6 py-2"
      data-testid="elimination-reveal-screen"
    >
      <div className="space-y-1 text-center">
        <span className="inline-block rounded-full border border-slate-700 bg-slate-900 px-3.5 py-1 text-xs font-bold tracking-wider text-slate-200 uppercase">
          Kết quả biểu quyết vòng {reveal.roundNumber}
        </span>
      </div>

      <div
        className={`space-y-5 rounded-3xl border-2 p-6 text-center shadow-2xl ${meta.cardClass}`}
      >
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-slate-300">
            Người chơi bị loại
          </p>
          <h1
            data-testid="eliminated-player-name"
            className="break-words text-[32px] leading-tight font-extrabold text-slate-50"
          >
            {reveal.playerName}
          </h1>
        </div>

        <div className="space-y-2 rounded-2xl border border-slate-800/90 bg-slate-950/85 p-5">
          <span
            className={`inline-block rounded-full border px-3.5 py-1 text-xs font-bold tracking-wider uppercase ${meta.badgeClass}`}
          >
            Thân phận thực sự
          </span>
          <p
            data-testid="eliminated-player-role"
            className={`text-3xl font-extrabold tracking-tight ${meta.titleClass}`}
          >
            {meta.roleTitle}
          </p>
        </div>

        <p className="mx-auto max-w-xs text-sm leading-relaxed text-slate-200">
          {meta.subtitle}
        </p>
      </div>

      <button
        type="button"
        data-testid="acknowledge-elimination-button"
        onClick={onContinue}
        className="min-h-[56px] w-full rounded-2xl bg-amber-400 px-5 text-base font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:bg-amber-300 active:scale-[0.99]"
      >
        {continueLabel}
      </button>
    </div>
  );
}
