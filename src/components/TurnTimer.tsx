import { useEffect, useState } from 'react';

const DEFAULT_SECONDS = 60;

export function TurnTimer() {
  const [enabled, setEnabled] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(DEFAULT_SECONDS);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!enabled || !running) return;
    if (secondsLeft <= 0) {
      setRunning(false);
      return;
    }

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [enabled, running, secondsLeft]);

  if (!enabled) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-200">
              Đồng hồ đếm ngược 60 giây
            </p>
            <p className="text-xs text-slate-400">
              Tùy chọn giới hạn thời gian nói (mặc định tắt)
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEnabled(true);
              setSecondsLeft(DEFAULT_SECONDS);
              setRunning(true);
            }}
            className="min-h-[48px] shrink-0 rounded-xl border border-slate-700 bg-slate-800 px-4 text-sm font-bold text-slate-100 transition-colors hover:border-slate-500 active:bg-slate-700"
          >
            Bật 60 giây
          </button>
        </div>
      </div>
    );
  }

  const pct = Math.max(0, Math.min(100, (secondsLeft / DEFAULT_SECONDS) * 100));
  const isUrgent = secondsLeft <= 10;

  return (
    <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
            Đồng hồ tùy chọn
          </p>
          <p
            className={`font-mono text-3xl font-extrabold ${
              secondsLeft === 0
                ? 'text-rose-400'
                : isUrgent
                  ? 'text-amber-300'
                  : 'text-slate-100'
            }`}
          >
            {secondsLeft === 0
              ? 'Hết giờ!'
              : `00:${String(secondsLeft).padStart(2, '0')}`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setRunning(false);
            setEnabled(false);
            setSecondsLeft(DEFAULT_SECONDS);
          }}
          className="min-h-[48px] rounded-xl border border-slate-700 bg-slate-800 px-3.5 text-xs font-semibold text-slate-300 hover:text-slate-100"
        >
          Tắt đồng hồ
        </button>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full transition-all duration-300 ${
            isUrgent ? 'bg-rose-500' : 'bg-amber-400'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            if (secondsLeft === 0) {
              setSecondsLeft(DEFAULT_SECONDS);
              setRunning(true);
            } else {
              setRunning((prev) => !prev);
            }
          }}
          className="min-h-[48px] rounded-xl bg-amber-400 px-4 text-sm font-extrabold text-slate-950 transition-colors hover:bg-amber-300"
        >
          {secondsLeft === 0
            ? 'Chạy lại 60s'
            : running
              ? 'Tạm dừng'
              : 'Tiếp tục'}
        </button>

        <button
          type="button"
          onClick={() => {
            setSecondsLeft(DEFAULT_SECONDS);
            setRunning(true);
          }}
          className="min-h-[48px] rounded-xl border border-slate-700 bg-slate-800 px-4 text-sm font-bold text-slate-100 transition-colors hover:border-slate-500"
        >
          Đặt lại 60s
        </button>
      </div>
    </div>
  );
}
