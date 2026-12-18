import type { Player, Role } from '../core/types';

export interface PlayerListProps {
  players: readonly Player[];
  firstSpeakerId?: string | null;
  revealRoles?: boolean;
}

const ROLE_BADGES: Record<
  Role,
  { label: string; className: string }
> = {
  civilian: {
    label: 'Dân thường',
    className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
  },
  wolf: {
    label: 'Sói',
    className: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
  },
  white: {
    label: 'Mũ trắng',
    className: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-200',
  },
};

export function PlayerList({
  players,
  firstSpeakerId = null,
  revealRoles = false,
}: PlayerListProps) {
  return (
    <ul className="space-y-2.5" aria-label="Danh sách người chơi">
      {players.map((player, index) => {
        const isFirstSpeaker = player.alive && player.id === firstSpeakerId;
        const roleMeta = ROLE_BADGES[player.role];

        return (
          <li
            key={player.id}
            className={`flex min-h-[54px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition-all ${
              !player.alive
                ? 'border-slate-800/80 bg-slate-900/40 opacity-55'
                : isFirstSpeaker
                  ? 'border-amber-400/70 bg-amber-500/10 shadow-sm shadow-amber-500/10'
                  : 'border-slate-800 bg-slate-900/85'
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  !player.alive
                    ? 'bg-slate-800 text-slate-500'
                    : isFirstSpeaker
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-200'
                }`}
              >
                {index + 1}
              </span>

              <div className="min-w-0">
                <p
                  className={`truncate text-base font-bold ${
                    !player.alive
                      ? 'text-slate-400 line-through'
                      : 'text-slate-100'
                  }`}
                >
                  {player.name}
                </p>

                {revealRoles && (
                  <p className="truncate text-xs text-slate-300">
                    {player.word ? `Từ: "${player.word}"` : 'Không có từ khóa'}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
              {isFirstSpeaker && !revealRoles && (
                <span className="rounded-full border border-amber-400/50 bg-amber-400/20 px-2.5 py-1 text-xs font-bold text-amber-200">
                  Mở lời vòng này
                </span>
              )}

              {!player.alive && (
                <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300">
                  Đã loại{player.eliminatedRound ? ` • V${player.eliminatedRound}` : ''}
                </span>
              )}

              {(revealRoles || !player.alive) && (
                <span
                  className={`rounded-full border px-2.5 py-1 text-xs font-bold ${roleMeta.className}`}
                >
                  {roleMeta.label}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
