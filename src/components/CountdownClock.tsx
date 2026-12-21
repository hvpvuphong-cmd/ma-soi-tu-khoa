import { useEffect, useRef, useState } from 'react';
import { FINAL_COUNTDOWN_SECONDS } from '../core/types';
import { soundEngine } from '../services/soundService';

export interface CountdownClockProps {
  totalSeconds: number;
  /** Nếu truyền deadlineMs (Phòng Online), đồng hồ tự đồng bộ theo mốc máy chủ */
  deadlineMs?: number | null;
  serverNowMs?: number;
  /** Khóa đổi lượt để đặt lại đồng hồ ở chế độ 1 máy */
  resetKey: string | number;
  label: string;
  onExpire: () => void;
}

function formatMmSs(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function CountdownClock({
  totalSeconds,
  deadlineMs = null,
  serverNowMs,
  resetKey,
  label,
  onExpire,
}: CountdownClockProps) {
  const clockOffsetRef = useRef(0);
  const localDeadlineRef = useRef<number>(Date.now() + totalSeconds * 1000);
  const lastBeepSecRef = useRef<number | null>(null);
  const expiredFiredRef = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    if (typeof serverNowMs === 'number' && serverNowMs > 0) {
      clockOffsetRef.current = serverNowMs - Date.now();
    }
  }, [serverNowMs]);

  const computeRemaining = (): number => {
    const target =
      deadlineMs !== null ? deadlineMs : localDeadlineRef.current;
    const nowAdjusted =
      deadlineMs !== null ? Date.now() + clockOffsetRef.current : Date.now();
    return Math.max(0, Math.ceil((target - nowAdjusted) / 1000));
  };

  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    computeRemaining(),
  );

  useEffect(() => {
    localDeadlineRef.current = Date.now() + totalSeconds * 1000;
    lastBeepSecRef.current = null;
    expiredFiredRef.current = false;
    setSecondsLeft(
      deadlineMs !== null ? computeRemaining() : totalSeconds,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey, deadlineMs, totalSeconds]);

  useEffect(() => {
    const tick = () => {
      const rem = computeRemaining();
      setSecondsLeft(rem);

      if (
        rem <= FINAL_COUNTDOWN_SECONDS &&
        rem >= 0 &&
        lastBeepSecRef.current !== rem
      ) {
        lastBeepSecRef.current = rem;
        soundEngine.playCountdownSecond(rem);
      }

      if (rem <= 0 && !expiredFiredRef.current) {
        expiredFiredRef.current = true;
        onExpireRef.current();
      }
    };

    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadlineMs, resetKey]);

  const pct = Math.max(
    0,
    Math.min(100, (secondsLeft / Math.max(1, totalSeconds)) * 100),
  );
  const isFinalTen = secondsLeft <= FINAL_COUNTDOWN_SECONDS;

  return (
    <div
      data-testid="countdown-clock"
      className={`space-y-2.5 rounded-2xl border p-4 transition-colors ${
        isFinalTen
          ? 'border-rose-500/70 bg-rose-950/40 shadow-lg shadow-rose-500/10'
          : 'border-slate-800 bg-slate-900/90'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold tracking-wider text-slate-300 uppercase">
          {label}
        </span>
        <span
          data-testid="countdown-time-text"
          className={`font-mono text-3xl font-extrabold tracking-tight ${
            isFinalTen
              ? 'animate-pulse text-rose-400'
              : 'text-amber-300'
          }`}
        >
          {formatMmSs(secondsLeft)}
        </span>
      </div>

      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full transition-all duration-200 ${
            isFinalTen ? 'bg-rose-500' : 'bg-amber-400'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {isFinalTen && secondsLeft > 0 && (
        <p className="text-center text-xs font-extrabold text-rose-300">
          ⏰ Còn {secondsLeft} giây cuối cùng!
        </p>
      )}
    </div>
  );
}
