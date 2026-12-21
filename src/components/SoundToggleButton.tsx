import { useEffect, useState } from 'react';
import {
  soundEngine,
  type SoundStateSnapshot,
} from '../services/soundService';

export function SoundToggleButton() {
  const [snap, setSnap] = useState<SoundStateSnapshot>(() =>
    soundEngine.getSnapshot(),
  );

  useEffect(() => {
    return soundEngine.subscribe(setSnap);
  }, []);

  return (
    <div className="flex items-center gap-1.5">
      {snap.enabled && snap.scene === 'lobby' && (
        <button
          type="button"
          title={
            snap.currentTrackTitle
              ? `Đang phát: ${snap.currentTrackTitle} — Bấm để đổi bài ngẫu nhiên`
              : 'Đổi bản nhạc sảnh ngẫu nhiên'
          }
          aria-label="Đổi bản nhạc sảnh ngẫu nhiên"
          onClick={() => {
            soundEngine.pickNextRandomLobbyTrack();
            soundEngine.playSfx('tap');
          }}
          className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800/90 px-2.5 text-xs font-bold text-amber-200 transition-colors hover:border-amber-400/50"
        >
          ⏭
        </button>
      )}

      <button
        type="button"
        data-testid="sound-toggle-button"
        aria-label={snap.enabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
        onClick={() => {
          soundEngine.toggleEnabled();
          if (soundEngine.getSnapshot().enabled) {
            soundEngine.playSfx('tap');
          }
        }}
        className={`flex min-h-[48px] min-w-[48px] items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors ${
          snap.enabled
            ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
            : 'border-slate-700 bg-slate-800/90 text-slate-300'
        }`}
      >
        {snap.enabled ? (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4 shrink-0"
            aria-hidden="true"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          </svg>
        ) : (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4 shrink-0"
            aria-hidden="true"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <line x1="23" x2="17" y1="9" y2="15" />
            <line x1="17" x2="23" y1="9" y2="15" />
          </svg>
        )}
        <span>{snap.enabled ? 'Âm thanh: BẬT' : 'Âm thanh: TẮT'}</span>
      </button>
    </div>
  );
}
