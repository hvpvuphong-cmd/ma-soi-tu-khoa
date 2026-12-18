import { useCallback, useEffect, useState, type PointerEvent } from 'react';
import type { Role } from '../core/types';

export interface HoldToRevealCardProps {
  role: Role;
  word: string | null;
  onRevealed: () => void;
}

export function HoldToRevealCard({
  role,
  word,
  onRevealed,
}: HoldToRevealCardProps) {
  const [isHolding, setIsHolding] = useState(false);
  const [tapModeEnabled, setTapModeEnabled] = useState(false);
  const [isTapOpen, setIsTapOpen] = useState(false);
  const [isDocumentHidden, setIsDocumentHidden] = useState(false);

  const hideImmediately = useCallback(() => {
    setIsHolding(false);
    setIsTapOpen(false);
  }, []);

  // Chống lộ qua hệ điều hành / chuyển ứng dụng (TC-04)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        setIsDocumentHidden(true);
        hideImmediately();
      } else {
        setIsDocumentHidden(false);
      }
    };

    const handleWindowBlur = () => {
      hideImmediately();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('pagehide', hideImmediately);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('pagehide', hideImmediately);
    };
  }, [hideImmediately]);

  const isRevealed =
    !isDocumentHidden && (tapModeEnabled ? isTapOpen : isHolding);

  const triggerReveal = () => {
    onRevealed();
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (tapModeEnabled) return;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Trình duyệt di động không hỗ trợ pointer capture
    }
    setIsDocumentHidden(false);
    setIsHolding(true);
    triggerReveal();
  };

  const handlePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (tapModeEnabled) return;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Bỏ qua lỗi giải phóng pointer
    }
    setIsHolding(false);
  };

  const handlePointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (tapModeEnabled) return;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        return;
      }
    } catch {
      // Bỏ qua lỗi kiểm tra pointer capture
    }
    setIsHolding(false);
  };

  const handleTapToggleCard = () => {
    if (!tapModeEnabled) return;
    setIsDocumentHidden(false);
    setIsTapOpen((prev) => {
      const next = !prev;
      if (next) triggerReveal();
      return next;
    });
  };

  return (
    <div
      className="select-none space-y-4"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Thẻ xem bí mật */}
      <div
        role="button"
        tabIndex={0}
        aria-label={
          tapModeEnabled
            ? 'Chạm vào thẻ để mở hoặc đóng từ khóa bí mật'
            : 'Nhấn và giữ thẻ này để xem từ khóa bí mật'
        }
        data-testid="hold-reveal-card"
        data-revealed={isRevealed ? 'true' : 'false'}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onPointerLeave={handlePointerLeave}
        onClick={handleTapToggleCard}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            if (tapModeEnabled) {
              handleTapToggleCard();
            } else {
              setIsHolding(true);
              triggerReveal();
            }
          }
        }}
        onKeyUp={(e) => {
          if (!tapModeEnabled && (e.key === ' ' || e.key === 'Enter')) {
            setIsHolding(false);
          }
        }}
        className={`relative flex min-h-[250px] w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 p-6 text-center transition-all ${
          isRevealed
            ? 'border-amber-400 bg-slate-900 shadow-lg shadow-amber-500/15'
            : 'border-slate-700 bg-slate-900/90 hover:border-slate-500 active:scale-[0.99]'
        }`}
        style={{
          WebkitTouchCallout: 'none',
          WebkitUserSelect: 'none',
          userSelect: 'none',
          touchAction: tapModeEnabled ? 'manipulation' : 'none',
        }}
      >
        {isRevealed ? (
          role === 'white' ? (
            <div className="space-y-3" data-testid="secret-content">
              <span className="inline-block rounded-full border border-fuchsia-400/50 bg-fuchsia-500/20 px-4 py-1 text-sm font-bold tracking-wide text-fuchsia-200 uppercase">
                Vai trò đặc biệt
              </span>
              <p className="text-3xl font-extrabold tracking-tight text-fuchsia-300">
                BẠN LÀ MŨ TRẮNG
              </p>
              <p className="mx-auto max-w-xs text-sm leading-relaxed text-slate-300">
                Bạn <strong>không có từ khóa</strong>. Hãy chú ý lắng nghe mô tả
                của mọi người để đoán từ khóa của Dân thường và khéo léo hòa
                nhập!
              </p>
            </div>
          ) : (
            <div className="space-y-3" data-testid="secret-content">
              <span className="inline-block rounded-full border border-amber-400/40 bg-amber-500/15 px-3.5 py-1 text-xs font-semibold tracking-wider text-amber-200 uppercase">
                Từ khóa bí mật của bạn
              </span>
              <p className="break-words text-3xl font-extrabold tracking-tight text-amber-300 sm:text-4xl">
                {word}
              </p>
              <p className="mx-auto max-w-xs text-xs leading-relaxed text-slate-300">
                Ghi nhớ kỹ từ này! Vai trò của bạn được ẩn để tăng kịch tính —
                hãy lắng nghe mọi người để tự suy luận phe của mình.
              </p>
            </div>
          )
        ) : (
          <div
            className="flex flex-col items-center space-y-3"
            data-testid="masked-content"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-amber-400">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-8 w-8"
                aria-hidden="true"
              >
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </div>
            <p className="text-lg font-bold text-slate-100">
              {tapModeEnabled
                ? 'CHẠM ĐỂ MỞ / ĐÓNG TỪ KHÓA'
                : 'NHẤN VÀ GIỮ ĐỂ XEM TỪ'}
            </p>
            <p className="max-w-xs text-sm text-slate-400">
              {tapModeEnabled
                ? 'Nhớ chạm lần nữa để đóng thẻ trước khi đưa máy cho người kế tiếp.'
                : 'Che màn hình khỏi ánh nhìn xung quanh. Thả tay ra từ khóa sẽ ẩn ngay lập tức.'}
            </p>
          </div>
        )}
      </div>

      {/* Công tắc dự phòng cho máy dán kính cường lực dày */}
      <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-2.5">
        <div className="pr-3">
          <p className="text-sm font-semibold text-slate-200">
            Chế độ chạm mở/đóng
          </p>
          <p className="text-xs text-slate-400">
            Dự phòng khi kính cường lực khó nhấn giữ
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={tapModeEnabled}
          data-testid="toggle-tap-mode"
          onClick={() => {
            setIsHolding(false);
            setIsTapOpen(false);
            setTapModeEnabled((prev) => !prev);
          }}
          className={`flex min-h-[48px] min-w-[76px] items-center justify-center rounded-xl border px-3 text-sm font-bold transition-colors ${
            tapModeEnabled
              ? 'border-amber-400 bg-amber-500/20 text-amber-200'
              : 'border-slate-700 bg-slate-800 text-slate-300'
          }`}
        >
          {tapModeEnabled ? 'Đang BẬT' : 'Đang TẮT'}
        </button>
      </div>
    </div>
  );
}
