import type { Player, Role } from './types';

export type PostEliminationOutcome =
  | { type: 'WIN'; winner: Role; winReason: string }
  | { type: 'FINAL_TWO_WHITE_GUESS'; whitePlayerId: string }
  | { type: 'CONTINUE' };

export function countAliveByRole(players: readonly Player[]): {
  totalAlive: number;
  civAlive: number;
  wolfAlive: number;
  whiteAlive: number;
  whitePlayersAlive: Player[];
} {
  let totalAlive = 0;
  let civAlive = 0;
  let wolfAlive = 0;
  const whitePlayersAlive: Player[] = [];

  for (const p of players) {
    if (!p.alive) continue;
    totalAlive++;
    if (p.role === 'civilian') civAlive++;
    else if (p.role === 'wolf') wolfAlive++;
    else if (p.role === 'white') whitePlayersAlive.push(p);
  }

  return {
    totalAlive,
    civAlive,
    wolfAlive,
    whiteAlive: whitePlayersAlive.length,
    whitePlayersAlive,
  };
}

/**
 * Đánh giá điều kiện thắng/chuyển pha sau khi đã loại người chơi (bước 3–6 trong GEMINI.md):
 * 3. Nếu wolfAlive === 0 && whiteAlive === 0 -> Dân thường thắng.
 * 4. Nếu alive.length === 2 && whiteAlive === 1 -> Chuyển sang WHITE_GUESS ('FINAL_TWO').
 * 5. Nếu wolfAlive >= civAlive + whiteAlive -> Sói thắng.
 * 6. Chưa kết thúc -> Tiếp tục sang vòng kế tiếp.
 */
export function evaluatePostElimination(
  players: readonly Player[],
): PostEliminationOutcome {
  const { totalAlive, civAlive, wolfAlive, whiteAlive, whitePlayersAlive } =
    countAliveByRole(players);

  if (wolfAlive === 0 && whiteAlive === 0) {
    return {
      type: 'WIN',
      winner: 'civilian',
      winReason:
        'Toàn bộ Sói và Mũ trắng đã bị loại. Phe Dân thường bảo vệ thành công từ khóa!',
    };
  }

  if (totalAlive === 2 && whiteAlive === 1) {
    return {
      type: 'FINAL_TWO_WHITE_GUESS',
      whitePlayerId: whitePlayersAlive[0].id,
    };
  }

  if (wolfAlive >= civAlive + whiteAlive) {
    return {
      type: 'WIN',
      winner: 'wolf',
      winReason:
        'Số Sói còn sống đã bằng hoặc vượt tổng số Dân thường và Mũ trắng. Phe Sói áp đảo thành công!',
    };
  }

  return { type: 'CONTINUE' };
}
