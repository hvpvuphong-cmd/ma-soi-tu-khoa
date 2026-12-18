export interface RoleCounts {
  civilianCount: number;
  wolfCount: number;
  whiteCount: number;
}

export interface RoleValidationResult {
  valid: boolean;
  error?: string;
}

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 15;

export const FIXED_ROLE_BALANCE: Readonly<Record<number, RoleCounts>> = {
  5: { civilianCount: 3, wolfCount: 1, whiteCount: 1 },
  6: { civilianCount: 4, wolfCount: 1, whiteCount: 1 },
  7: { civilianCount: 4, wolfCount: 2, whiteCount: 1 },
  8: { civilianCount: 5, wolfCount: 2, whiteCount: 1 },
  9: { civilianCount: 6, wolfCount: 2, whiteCount: 1 },
  10: { civilianCount: 6, wolfCount: 2, whiteCount: 2 },
  11: { civilianCount: 7, wolfCount: 2, whiteCount: 2 },
  12: { civilianCount: 7, wolfCount: 3, whiteCount: 2 },
  13: { civilianCount: 8, wolfCount: 3, whiteCount: 2 },
  14: { civilianCount: 9, wolfCount: 3, whiteCount: 2 },
  15: { civilianCount: 9, wolfCount: 4, whiteCount: 2 },
};

export function getDefaultRoleCounts(totalPlayers: number): RoleCounts {
  const clamped = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(totalPlayers)));
  const entry = FIXED_ROLE_BALANCE[clamped];
  return { ...entry };
}

export function validateRoleConfig(
  counts: RoleCounts,
  expectedTotal?: number,
): RoleValidationResult {
  const { civilianCount, wolfCount, whiteCount } = counts;

  if (
    !Number.isInteger(civilianCount) ||
    !Number.isInteger(wolfCount) ||
    !Number.isInteger(whiteCount)
  ) {
    return { valid: false, error: 'Số lượng mỗi vai trò phải là số nguyên.' };
  }

  const total = civilianCount + wolfCount + whiteCount;

  if (total < MIN_PLAYERS || total > MAX_PLAYERS) {
    return {
      valid: false,
      error: `Tổng số người chơi phải từ ${MIN_PLAYERS} đến ${MAX_PLAYERS} người.`,
    };
  }

  if (expectedTotal !== undefined && total !== expectedTotal) {
    return {
      valid: false,
      error: `Tổng số vai trò (${total}) chưa khớp với số người chơi (${expectedTotal}).`,
    };
  }

  if (wolfCount < 1) {
    return { valid: false, error: 'Phải có ít nhất 1 Sói trong ván chơi.' };
  }

  if (whiteCount < 0) {
    return { valid: false, error: 'Số lượng Mũ trắng không được âm.' };
  }

  if (civilianCount < wolfCount + 1) {
    return {
      valid: false,
      error: 'Số Dân thường phải nhiều hơn số Sói ít nhất 1 người (Dân >= Sói + 1).',
    };
  }

  return { valid: true };
}
