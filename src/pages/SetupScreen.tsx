import { useState, type FormEvent } from 'react';
import { AndroidAppPanel } from '../components/AndroidAppPanel';
import { SoundToggleButton } from '../components/SoundToggleButton';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  validateRoleConfig,
} from '../core/roleBalance';
import {
  GAME_THEMES,
  type Difficulty,
  type GameConfig,
} from '../core/types';
import {
  RANDOM_THEME_OPTION,
  type PairSourceMode,
} from '../services/pairService';

export interface SetupScreenProps {
  config: GameConfig;
  unusedAiPairsCount: number;
  remainingFallbackCount: number;
  totalFallbackCount: number;
  pairSourceMode: PairSourceMode;
  onSetPlayerNames: (names: string[]) => void;
  onUpdateConfig: (patch: Partial<GameConfig>) => void;
  onStartGame: () => void;
  onOpenOnlineMode: () => void;
}

const SUGGESTED_VIET_NAMES = [
  'Minh',
  'Lan',
  'Tuấn',
  'Hương',
  'Nam',
  'Vy',
  'Khoa',
  'Linh',
  'Đức',
  'Thảo',
  'Hoàng',
  'Mai',
  'Phúc',
  'Trang',
  'Quân',
];

const DIFFICULTY_OPTIONS: { value: Difficulty; label: string; desc: string }[] =
  [
    { value: 'de', label: 'Dễ', desc: 'Dễ phân biệt' },
    { value: 'trung_binh', label: 'Trung bình', desc: 'Cân não vừa' },
    { value: 'kho', label: 'Khó', desc: 'Rất sát nghĩa' },
  ];

export function SetupScreen({
  config,
  unusedAiPairsCount,
  remainingFallbackCount,
  totalFallbackCount,
  pairSourceMode,
  onSetPlayerNames,
  onUpdateConfig,
  onStartGame,
  onOpenOnlineMode,
}: SetupScreenProps) {
  const [quickInput, setQuickInput] = useState('');

  const playerCount = config.playerNames.length;
  const validation = validateRoleConfig(
    {
      civilianCount: config.civilianCount,
      wolfCount: config.wolfCount,
      whiteCount: config.whiteCount,
    },
    playerCount,
  );

  const parseAndAppendNames = (raw: string) => {
    const tokens = raw
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (tokens.length === 0) return;

    const merged = [...config.playerNames];
    for (const token of tokens) {
      if (merged.length >= MAX_PLAYERS) break;
      merged.push(token);
    }
    onSetPlayerNames(merged);
  };

  const handleQuickAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!quickInput.trim()) return;
    parseAndAppendNames(quickInput);
    setQuickInput('');
  };

  const handleAdjustPlayerCount = (targetCount: number) => {
    const clamped = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, targetCount));
    if (clamped === playerCount) return;

    if (clamped < playerCount) {
      onSetPlayerNames(config.playerNames.slice(0, clamped));
      return;
    }

    const next = [...config.playerNames];
    const existingLower = new Set(next.map((n) => n.toLowerCase()));
    for (const candidate of SUGGESTED_VIET_NAMES) {
      if (next.length >= clamped) break;
      if (!existingLower.has(candidate.toLowerCase())) {
        next.push(candidate);
        existingLower.add(candidate.toLowerCase());
      }
    }
    while (next.length < clamped) {
      next.push(`Người ${next.length + 1}`);
    }
    onSetPlayerNames(next);
  };

  const handleRemovePlayerAt = (idx: number) => {
    const next = config.playerNames.filter((_, i) => i !== idx);
    onSetPlayerNames(next);
  };

  const adjustWolfCount = (delta: number) => {
    const nextWolf = config.wolfCount + delta;
    const nextCiv = playerCount - nextWolf - config.whiteCount;
    if (nextWolf < 1 || nextCiv < 1) return;
    onUpdateConfig({
      customRoleMode: true,
      wolfCount: nextWolf,
      civilianCount: nextCiv,
    });
  };

  const adjustWhiteCount = (delta: number) => {
    const nextWhite = config.whiteCount + delta;
    const nextCiv = playerCount - config.wolfCount - nextWhite;
    if (nextWhite < 0 || nextCiv < 1) return;
    onUpdateConfig({
      customRoleMode: true,
      whiteCount: nextWhite,
      civilianCount: nextCiv,
    });
  };

  const themeChoices = [...GAME_THEMES, RANDOM_THEME_OPTION];

  return (
    <div className="space-y-5 pb-6">
      {/* Đầu trang & Chuyển chế độ Chuyền tay / Phòng Online */}
      <header className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-50">
              Ma Sói Từ Khóa
            </h1>
            <p className="text-xs text-slate-300">
              3 Vai trò • 5–15 người • Hỗ trợ Mic Online
            </p>
          </div>
          <SoundToggleButton />
        </div>

        {/* Thanh chọn chế độ chơi */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="min-h-[50px] rounded-xl border-2 border-amber-400 bg-amber-500/20 px-3 text-xs font-extrabold text-amber-200"
          >
            📱 Chuyền tay 1 máy
          </button>
          <button
            type="button"
            data-testid="switch-online-mode-button"
            onClick={onOpenOnlineMode}
            className="min-h-[50px] rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-3 text-xs font-extrabold text-emerald-200 transition-colors hover:bg-emerald-500/25"
          >
            🎙️ Phòng Online + Mic
          </button>
        </div>

        <div
          data-testid="pair-source-badge"
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
            unusedAiPairsCount > 0
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
              : pairSourceMode === 'fetching'
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                : 'border-slate-700 bg-slate-800/90 text-slate-200'
          }`}
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              unusedAiPairsCount > 0
                ? 'bg-emerald-400'
                : pairSourceMode === 'fetching'
                  ? 'animate-pulse bg-sky-400'
                  : 'bg-amber-400'
            }`}
          />
          <span>
            {unusedAiPairsCount > 0
              ? `Kho AI sẵn sàng: ${unusedAiPairsCount} cặp • Kho máy: ${remainingFallbackCount}/${totalFallbackCount} cặp`
              : pairSourceMode === 'fetching'
                ? `Đang nạp ngầm từ AI • Kho sẵn có ${remainingFallbackCount}/${totalFallbackCount} cặp`
                : `Chế độ ngoại tuyến • Kho sẵn có ${remainingFallbackCount}/${totalFallbackCount} cặp`}
          </span>
        </div>
      </header>

      {/* 1. Danh sách người chơi */}
      <section className="space-y-3.5 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-100">
              1. Người chơi ({playerCount}/{MAX_PLAYERS})
            </h2>
            <p className="text-xs text-slate-300">
              Nhập nhanh bằng dấu phẩy hoặc nhấn Enter
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Giảm số người chơi"
              data-testid="decrease-players"
              disabled={playerCount <= MIN_PLAYERS}
              onClick={() => handleAdjustPlayerCount(playerCount - 1)}
              className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-lg font-extrabold text-slate-100 disabled:opacity-40"
            >
              −
            </button>
            <button
              type="button"
              aria-label="Tăng số người chơi"
              data-testid="increase-players"
              disabled={playerCount >= MAX_PLAYERS}
              onClick={() => handleAdjustPlayerCount(playerCount + 1)}
              className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-lg font-extrabold text-slate-100 disabled:opacity-40"
            >
              +
            </button>
          </div>
        </div>

        <form onSubmit={handleQuickAddSubmit} className="flex gap-2">
          <input
            type="text"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === ',') {
                const trimmed = quickInput.trim();
                if (trimmed.length > 0 && playerCount < MAX_PLAYERS) {
                  e.preventDefault();
                  parseAndAppendNames(trimmed);
                  setQuickInput('');
                }
              }
            }}
            placeholder="VD: Minh, Lan, Tuấn..."
            aria-label="Nhập tên người chơi"
            className="min-h-[48px] min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-base text-slate-100 placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!quickInput.trim() || playerCount >= MAX_PLAYERS}
            className="min-h-[48px] min-w-[72px] shrink-0 rounded-xl bg-amber-400 px-4 text-sm font-extrabold text-slate-950 transition-colors hover:bg-amber-300 disabled:opacity-40"
          >
            Thêm
          </button>
        </form>

        {playerCount > 0 ? (
          <div className="grid grid-cols-2 gap-2">
            {config.playerNames.map((name, idx) => (
              <div
                key={`${idx}-${name}`}
                className="flex min-h-[48px] items-center justify-between gap-1 rounded-xl border border-slate-800 bg-slate-950/90 pl-3 pr-1"
              >
                <span className="min-w-0 truncate text-sm font-semibold text-slate-100">
                  <span className="mr-1.5 text-xs text-amber-300">
                    {idx + 1}.
                  </span>
                  {name}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemovePlayerAt(idx)}
                  aria-label={`Xóa ${name}`}
                  className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-lg text-sm font-bold text-slate-300 hover:bg-slate-800 hover:text-rose-300"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-slate-700 p-3 text-center text-sm text-slate-300">
            Chưa có người chơi nào. Hãy thêm từ 5 đến 15 tên!
          </p>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleAdjustPlayerCount(Math.max(6, playerCount))}
            disabled={playerCount >= 6}
            className="min-h-[48px] flex-1 rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-xs font-bold text-slate-200 disabled:opacity-40"
          >
            Điền nhanh đủ 6 người
          </button>
          <button
            type="button"
            onClick={() => onSetPlayerNames([])}
            disabled={playerCount === 0}
            className="min-h-[48px] rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 text-xs font-bold text-slate-300 hover:text-rose-300 disabled:opacity-40"
          >
            Xóa hết tên
          </button>
        </div>
      </section>

      {/* 2. Cơ cấu vai trò */}
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-100">
              2. Phân bổ vai trò
            </h2>
            <p className="text-xs text-slate-300">
              {config.customRoleMode
                ? 'Đang chỉnh thủ công'
                : 'Tự động cân bằng chuẩn'}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateConfig({ customRoleMode: !config.customRoleMode })
            }
            className={`min-h-[48px] rounded-xl border px-3.5 text-xs font-bold transition-colors ${
              config.customRoleMode
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-800 text-slate-200'
            }`}
          >
            {config.customRoleMode ? 'Về tự động' : 'Tùy chỉnh'}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5">
            <p className="text-xs font-semibold text-emerald-200">Dân thường</p>
            <p className="mt-0.5 text-2xl font-extrabold text-emerald-300">
              {config.civilianCount}
            </p>
          </div>
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5">
            <p className="text-xs font-semibold text-rose-200">Sói</p>
            <p className="mt-0.5 text-2xl font-extrabold text-rose-300">
              {config.wolfCount}
            </p>
          </div>
          <div className="rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/10 p-2.5">
            <p className="text-xs font-semibold text-fuchsia-200">Mũ trắng</p>
            <p className="mt-0.5 text-2xl font-extrabold text-fuchsia-300">
              {config.whiteCount}
            </p>
          </div>
        </div>

        {config.customRoleMode && (
          <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-rose-200">
                Số lượng Sói (tối thiểu 1)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Giảm Sói"
                  onClick={() => adjustWolfCount(-1)}
                  className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-lg font-bold text-slate-100"
                >
                  −
                </button>
                <span className="w-6 text-center text-base font-extrabold text-slate-100">
                  {config.wolfCount}
                </span>
                <button
                  type="button"
                  aria-label="Tăng Sói"
                  onClick={() => adjustWolfCount(1)}
                  className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-lg font-bold text-slate-100"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-fuchsia-200">
                Số lượng Mũ trắng
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Giảm Mũ trắng"
                  onClick={() => adjustWhiteCount(-1)}
                  className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-lg font-bold text-slate-100"
                >
                  −
                </button>
                <span className="w-6 text-center text-base font-extrabold text-slate-100">
                  {config.whiteCount}
                </span>
                <button
                  type="button"
                  aria-label="Tăng Mũ trắng"
                  onClick={() => adjustWhiteCount(1)}
                  className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-lg font-bold text-slate-100"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        )}

        {!validation.valid && (
          <p
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200"
          >
            {validation.error}
          </p>
        )}
      </section>

      {/* 3. Chủ đề & Độ khó */}
      <section className="space-y-3.5 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
        <h2 className="text-base font-bold text-slate-100">
          3. Chủ đề & Độ khó từ khóa
        </h2>

        <div className="grid grid-cols-2 gap-2">
          {themeChoices.map((themeName) => {
            const active = config.theme === themeName;
            return (
              <button
                key={themeName}
                type="button"
                onClick={() => onUpdateConfig({ theme: themeName })}
                className={`min-h-[48px] rounded-xl border px-3 py-2 text-left text-xs font-bold transition-colors ${
                  active
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-950/70 text-slate-200 hover:border-slate-600'
                }`}
              >
                {themeName}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {DIFFICULTY_OPTIONS.map((opt) => {
            const active = config.difficulty === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onUpdateConfig({ difficulty: opt.value })}
                className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center transition-colors ${
                  active
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-950/70 text-slate-200'
                }`}
              >
                <span className="text-sm font-extrabold">{opt.label}</span>
                <span className="text-[11px] text-slate-300">{opt.desc}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Quy tắc nâng cao */}
      <section className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/85 p-4">
        <h2 className="text-base font-bold text-slate-100">4. Tùy chọn luật</h2>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
          <div>
            <p className="text-sm font-semibold text-slate-100">
              Ngăn Mũ trắng mở lời vòng 1
            </p>
            <p className="text-xs text-slate-300">
              Giúp Mũ trắng không bị lộ ngay câu đầu tiên
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.preventWhiteFirstSpeaker}
            onClick={() =>
              onUpdateConfig({
                preventWhiteFirstSpeaker: !config.preventWhiteFirstSpeaker,
              })
            }
            className={`min-h-[48px] min-w-[72px] shrink-0 rounded-xl border px-3 text-xs font-extrabold transition-colors ${
              config.preventWhiteFirstSpeaker
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            {config.preventWhiteFirstSpeaker ? 'BẬT' : 'TẮT'}
          </button>
        </div>
      </section>

      {/* Nút bắt đầu */}
      <button
        type="button"
        data-testid="start-game-button"
        disabled={!validation.valid}
        onClick={onStartGame}
        className="min-h-[56px] w-full rounded-2xl bg-amber-400 px-6 text-lg font-extrabold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:bg-amber-300 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
      >
        Bắt đầu ván chơi ({playerCount} người)
      </button>

      {/* Khung cài đặt ứng dụng Android & quản lý cập nhật phiên bản */}
      <AndroidAppPanel />
    </div>
  );
}
