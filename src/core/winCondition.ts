import type { Player, Role } from './types';

export type PostEliminationOutcome =
  | { type: 'WIN'; winner: Role; winReason: string }
  | { type: 'CONTINUE' };

export function countAliveByRole(players: readonly Player[]): {
  totalAlive: number;
  civAlive: number;
  wolfAlive: number;
  whiteAlive: number;
} {
  let totalAlive = 0;
  let civAlive = 0;
  let wolfAlive = 0;
  let whiteAlive = 0;

  for (const p of players) {
    if (!p.alive) continue;
    totalAlive++;
    if (p.role === 'civilian') civAlive++;
    else if (p.role === 'wolf') wolfAlive++;
    else if (p.role === 'white') whiteAlive++;
  }

  return {
    totalAlive,
    civAlive,
    wolfAlive,
    whiteAlive,
  };
}

/**
 * Đánh giá thắng/thua sau khi đã loại người chơi (không còn màn Mũ trắng đoán từ lật kèo):
 * 1. Nếu wolfAlive === 0 && whiteAlive === 0 -> Dân thường thắng.
 * 2. Nếu totalAlive <= 2 && whiteAlive >= 1 -> Mũ trắng thắng (ẩn mình sống sót tới 2 người cuối).
 * 3. Nếu wolfAlive >= civAlive + whiteAlive -> Sói thắng.
 * 4. Chưa kết thúc -> Tiếp tục sang vòng kế tiếp.
 */
export function evaluatePostElimination(
  players: readonly Player[],
): PostEliminationOutcome {
  const { totalAlive, civAlive, wolfAlive, whiteAlive } =
    countAliveByRole(players);

  if (wolfAlive === 0 && whiteAlive === 0) {
    return {
      type: 'WIN',
      winner: 'civilian',
      winReason:
        'Toàn bộ Sói và Mũ trắng đã bị loại. Phe Dân thường bảo vệ thành công từ khóa!',
    };
  }

  if (totalAlive <= 2 && whiteAlive >= 1) {
    return {
      type: 'WIN',
      winner: 'white',
      winReason:
        'Dù không có từ khóa trong tay, Mũ trắng đã ẩn mình xuất sắc sống sót đến 2 người cuối cùng và giành chiến thắng!',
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
